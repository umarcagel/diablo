/**
 * Speech-to-text with automatic provider switching.
 *
 * OpenRouter, Groq and Mistral can transcribe; Gemini cannot (through its
 * OpenAI-compatible endpoint), so it is skipped here. Providers are tried in
 * the user's order. Pure TypeScript: the app injects how to build the file
 * part so this runs unchanged in Node tests.
 */
import { PROVIDERS, orderProviders, sttProviders, type ProviderId } from "../shared/providers";
import { cooldownFor, isCoolingDown, setCooldown, type ProviderRuntime } from "./failover";

export class SttError extends Error {
  constructor(
    public code: "NO_STT_PROVIDER" | "NO_SPEECH" | "ALL_FAILED",
    message: string,
  ) {
    super(message);
  }
}

type Attempt = { id: ProviderId; reason: string; code: string };

function reasonFor(status: number): { code: string; reason: string } {
  if (status === 401 || status === 403) return { code: "UNAUTHORIZED", reason: "rejected its API key" };
  if (status === 429) return { code: "RATE_LIMITED", reason: "hit its rate limit" };
  if (status === 402) return { code: "QUOTA", reason: "is out of credit or quota" };
  return { code: "PROVIDER_ERROR", reason: `failed (HTTP ${status})` };
}

export async function transcribeWithFailover(opts: {
  providers: ProviderRuntime[];
  defaultId: ProviderId;
  autoSwitch: boolean;
  /** Called lazily, only for providers that need a multipart file. */
  makeFilePart: () => unknown;
  /** Called lazily, only for providers that need base64 JSON. */
  readBase64: () => Promise<string>;
  fetchImpl?: typeof fetch;
  makeForm?: () => { append(name: string, value: unknown, filename?: string): void };
  onSwitch?: (info: { from: ProviderId; to: ProviderId; reason: string }) => void;
  timeoutMs?: number;
}): Promise<{ text: string; provider: ProviderId }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const byId = new Map(opts.providers.map((p) => [p.id, p]));
  let order = sttProviders(orderProviders([...byId.keys()], opts.defaultId, (id) => isCoolingDown(id)));
  if (!opts.autoSwitch) order = order.slice(0, 1);
  if (order.length === 0) {
    throw new SttError(
      "NO_STT_PROVIDER",
      "Voice transcription needs a Groq, Mistral or OpenRouter key. Add one in Menu > AI providers (Gemini can't transcribe speech).",
    );
  }

  const attempts: Attempt[] = [];
  for (let i = 0; i < order.length; i++) {
    const id = order[i];
    const info = PROVIDERS[id];
    const spec = info.stt!;
    const key = byId.get(id)!.apiKey;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 45_000);
    try {
      let response: Response;
      if (spec.kind === "openrouter-json") {
        response = await fetchImpl(spec.url, {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "Diablo" },
          body: JSON.stringify({
            model: spec.model,
            input_audio: { data: await opts.readBase64(), format: "m4a" },
            language: "en",
          }),
          signal: controller.signal,
        });
      } else {
        const form = opts.makeForm ? opts.makeForm() : new FormData();
        form.append("file", opts.makeFilePart(), "diablo.m4a");
        form.append("model", spec.model);
        form.append("language", "en");
        response = await fetchImpl(spec.url, {
          method: "POST",
          headers: { Authorization: `Bearer ${key}` },
          body: form as unknown as BodyInit,
          signal: controller.signal,
        });
      }

      if (!response.ok) {
        const r = reasonFor(response.status);
        attempts.push({ id, ...r });
        setCooldown(id, cooldownFor(r.code));
      } else {
        const json = (await response.json().catch(() => null)) as { text?: unknown } | null;
        if (!json || typeof json.text !== "string") {
          attempts.push({ id, code: "PROVIDER_ERROR", reason: "returned an unexpected response" });
        } else if (!json.text.trim()) {
          // The clip was heard but has no words; another provider will not invent some.
          throw new SttError("NO_SPEECH", "No words were detected in that recording.");
        } else {
          return { text: json.text.trim(), provider: id };
        }
      }
    } catch (error) {
      if (error instanceof SttError) throw error;
      const timedOut = error instanceof Error && error.name === "AbortError";
      attempts.push({
        id,
        code: timedOut ? "TIMEOUT" : "PROVIDER_ERROR",
        reason: timedOut ? "took too long" : "couldn't be reached",
      });
      setCooldown(id, cooldownFor(timedOut ? "TIMEOUT" : "PROVIDER_ERROR"));
    } finally {
      clearTimeout(timer);
    }
    const last = attempts[attempts.length - 1];
    const next = order[i + 1];
    if (next && last) opts.onSwitch?.({ from: id, to: next, reason: `${info.name} ${last.reason}` });
  }

  const summary = attempts.map((a) => `${PROVIDERS[a.id].name} ${a.reason}`).join("; ");
  const only = attempts.length === 1 ? attempts[0] : null;
  const hint =
    only?.code === "UNAUTHORIZED"
      ? " Re-enter the key in Menu > AI providers."
      : only?.code === "RATE_LIMITED"
        ? " Wait a minute, or add another speech provider (Groq, Mistral or OpenRouter)."
        : " Check the connection and retry.";
  throw new SttError("ALL_FAILED", `Couldn't transcribe: ${summary}.${hint}`);
}
