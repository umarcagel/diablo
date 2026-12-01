import { redactSecrets } from "../shared/secrets";
/**
 * Multi-provider chat with automatic switching.
 *
 * Providers are tried in order (the user's default first). If one is rate
 * limited, out of quota, rejects its key, times out or is down, Diablo moves
 * to the next configured provider and remembers to avoid the failed one for a
 * while. Nothing here touches React Native, so it is unit tested in Node.
 */
import { geminiModelCaller } from "./gemini";
import { AgentError, runAgentStep, type AgentStepInput } from "../server/agent/run";
import type { AgentStepResult } from "../shared/agent-tools";
import { PROVIDERS, orderProviders, type ProviderId } from "../shared/providers";
import { filterForAttachments, lastAttachments, noProviderMessage, prepareMessages } from "./attachments-prep";

export type ProviderRuntime = { id: ProviderId; apiKey: string; model?: string };

/** In-memory "avoid until" times so one rate-limited provider is skipped for a while. */
const cooldownUntil = new Map<ProviderId, number>();

export function isCoolingDown(id: ProviderId, now = Date.now()): boolean {
  return (cooldownUntil.get(id) ?? 0) > now;
}
export function setCooldown(id: ProviderId, ms: number, now = Date.now()): void {
  cooldownUntil.set(id, now + ms);
}
export function clearCooldowns(): void {
  cooldownUntil.clear();
}

export function cooldownFor(code: string, retryAfterMs?: number): number {
  if (retryAfterMs && retryAfterMs > 0) return Math.min(retryAfterMs, 10 * 60_000);
  switch (code) {
    case "RATE_LIMITED":
      return 60_000;
    case "QUOTA":
      return 10 * 60_000;
    case "UNAUTHORIZED":
      return 30 * 60_000;
    default:
      return 30_000;
  }
}

export function reasonText(code: string): string {
  switch (code) {
    case "RATE_LIMITED":
      return "hit its rate limit";
    case "QUOTA":
      return "is out of credit or quota";
    case "UNAUTHORIZED":
      return "rejected its API key";
    case "TIMEOUT":
      return "took too long";
    case "EMPTY":
      return "returned an empty reply";
    default:
      return "is unavailable";
  }
}

export type SwitchInfo = { from: ProviderId; to: ProviderId; reason: string };

export type FailoverResult = {
  result: AgentStepResult;
  provider: ProviderId;
  switches: SwitchInfo[];
};

/** Nothing that looks like a recovery phrase, private key or wallet address ever leaves the phone. */
export function redactInput(input: Omit<AgentStepInput, "model">): Omit<AgentStepInput, "model"> {
  const messages = input.messages.map((m) => (typeof m.content === "string" ? { ...m, content: redactSecrets(m.content) } : m)) as AgentStepInput["messages"];
  const mem = input.context?.memoryLines;
  const context = input.context && mem ? { ...input.context, memoryLines: mem.map(redactSecrets) } : input.context;
  return { ...input, messages, context };
}

export async function chatWithFailover(
  rawInput: Omit<AgentStepInput, "model">,
  opts: {
    providers: ProviderRuntime[];
    defaultId: ProviderId;
    autoSwitch: boolean;
    fetchImpl?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
    onSwitch?: (info: SwitchInfo) => void;
  },
): Promise<FailoverResult> {
  const input = redactInput(rawInput);
  const byId = new Map(opts.providers.map((p) => [p.id, p]));
  let order = orderProviders([...byId.keys()], opts.defaultId, (id) => isCoolingDown(id));
  const atts = lastAttachments(input.messages);
  if (atts.length > 0) {
    order = filterForAttachments(order, atts);
    if (order.length === 0) throw new AgentError("NOT_CONFIGURED", noProviderMessage(atts));
  }
  if (!opts.autoSwitch) order = order.slice(0, 1);
  const ocrCache = new Map<string, string>();
  if (order.length === 0) {
    throw new AgentError("NOT_CONFIGURED", "No AI provider key is saved yet. Add one in Menu > AI providers.");
  }

  const failures: Array<{ id: ProviderId; code: string; message: string }> = [];
  const switches: SwitchInfo[] = [];

  for (let i = 0; i < order.length; i++) {
    const id = order[i];
    const runtime = byId.get(id)!;
    const info = PROVIDERS[id];
    try {
      const stepInput =
        atts.length > 0
          ? { ...input, messages: await prepareMessages(input.messages, id, byId.get("mistral")?.apiKey, ocrCache, opts.fetchImpl) }
          : input;
      if (info.native === "gemini") {
        // Gemini uses its own request format and always the single model in shared/gemini.ts.
        const result = await runAgentStep(stepInput, {
          apiKey: runtime.apiKey,
          modelCaller: geminiModelCaller(runtime.apiKey, opts.fetchImpl, opts.sleep),
          endpoint: { url: info.chatUrl, model: info.defaultModel },
          fetchImpl: opts.fetchImpl,
          sleep: opts.sleep,
        });
        return { result, provider: id, switches };
      }
      const saved = runtime.model?.trim();
      const usable = saved && !info.retiredModels?.includes(saved) ? saved : info.defaultModel;
      const candidates = [usable, ...(info.fallbackModels ?? []).filter((m) => m !== usable)];
      let result: AgentStepResult | undefined;
      for (let m = 0; m < candidates.length; m++) {
        try {
          result = await runAgentStep(stepInput, {
            apiKey: runtime.apiKey,
            endpoint: {
              url: info.chatUrl,
              model: candidates[m],
              openRouterExtras: info.openRouterExtras,
              simpleSchemas: info.simpleSchemas,
            },
            referer: "https://diablo.app",
            fetchImpl: opts.fetchImpl,
            sleep: opts.sleep,
          });
          break;
        } catch (inner) {
          const missing =
            inner instanceof AgentError &&
            /does not exist|not found|decommission|no access|deprecated|no longer supported/i.test(inner.message);
          if (!missing || m === candidates.length - 1) throw inner;
          console.warn("Diablo", `${info.name} model ${candidates[m]} unavailable; trying ${candidates[m + 1]}`);
        }
      }
      return { result: result!, provider: id, switches };
    } catch (error) {
      if (!(error instanceof AgentError) || error.code === "LOOP" || error.code === "NOT_CONFIGURED") {
        throw error;
      }
      failures.push({ id, code: error.code, message: error.message });
      console.warn("Diablo", `${info.name} failed (${error.code}): ${error.message.slice(0, 500)}`);
      setCooldown(id, cooldownFor(error.code, error.retryAfterMs));
      const next = order[i + 1];
      if (next) {
        const sw = { from: id, to: next, reason: `${info.name} ${reasonText(error.code)}` };
        switches.push(sw);
        opts.onSwitch?.(sw);
      }
    }
  }

  // Everything failed. Single provider: keep its own message. Several: summarise.
  if (failures.length === 1) {
    const f = failures[0];
    const name = PROVIDERS[f.id].name;
    const hint =
      f.code === "RATE_LIMITED"
        ? " Wait a minute, or add another provider in Menu > AI providers so Diablo can switch."
        : f.code === "UNAUTHORIZED"
          ? " Re-enter the key in Menu > AI providers."
          : "";
    const real = f.message.trim().slice(0, 500);
    throw new AgentError(f.code as AgentError["code"], `${name} ${reasonText(f.code)}. ${real}${hint}`);
  }
  const summary = failures
    .map((f) => `${PROVIDERS[f.id].name} ${reasonText(f.code)} (${f.message.trim().slice(0, 160)})`)
    .join("; ");
  throw new AgentError("PROVIDER_ERROR", `All your AI providers failed: ${summary}. Try again in a minute.`);
}
