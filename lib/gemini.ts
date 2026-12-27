/**
 * Gemini through Google's native generateContent API.
 *
 *   POST https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent
 *   header  x-goog-api-key: <key, trimmed>
 *   body    {"contents":[{"parts":[{"text":"..."}]}]}
 *   reply   candidates[0].content.parts[0].text
 *
 * Every failure is logged with console.error (tag "Diablo"; in Android logcat
 * it appears under ReactNativeJS) with the HTTP status and the full response
 * body, and the real error is thrown so the app can show it.
 */
import { AgentError, buildSystemPrompt, type AgentContext, type ModelCaller, type ModelReply } from "../server/agent/run";
import { textPartOf } from "../shared/attachments";
import { GEMINI_KEY_HEADER, GEMINI_MODEL, GEMINI_URL } from "../shared/gemini";
import type { AgentStepResult, ToolCall, WireMessage } from "../shared/agent-tools";

type Content = { role?: "user" | "model"; parts: Array<{ text: string }> };

/** Convert the app's conversation into Gemini "contents" (alternating user/model turns). */
export function toGeminiContents(messages: WireMessage[]): Content[] {
  const turns: Array<{ role: "user" | "model"; text: string }> = [];
  for (const m of messages) {
    let role: "user" | "model";
    let text: string;
    if (m.role === "user") {
      role = "user";
      text = m.content;
    } else if (m.role === "assistant") {
      role = "model";
      text = m.content;
    } else {
      // Tool results from a turn that started on another provider.
      role = "user";
      text = `Result of ${m.name}: ${m.content}`;
    }
    if (!text.trim()) continue;
    const last = turns[turns.length - 1];
    if (last && last.role === role) last.text += `\n${text}`;
    else turns.push({ role, text });
  }
  while (turns.length && turns[0].role === "model") turns.shift();
  return turns.map((t) => ({ role: t.role, parts: [{ text: t.text }] }));
}

function logFailure(status: number | string, body: string) {
  // Equivalent of Log.e("Diablo", ...) in a React Native app.
  console.error("Diablo", `Gemini request failed. HTTP ${status}. Response body: ${body}`);
}

function errorFromBody(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string; status?: string } };
    if (parsed.error?.message) return parsed.error.message;
  } catch {
    // not JSON; fall through to the raw text
  }
  return body.trim().slice(0, 400) || "(empty response)";
}

export async function geminiChat(
  rawKey: string,
  messages: WireMessage[],
  context: AgentContext | undefined,
  fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): Promise<AgentStepResult> {
  const apiKey = rawKey.trim(); // keys pasted from a browser often carry a newline or space
  if (!apiKey) throw new AgentError("UNAUTHORIZED", "Gemini: no API key is saved.");

  const contents = toGeminiContents(messages);
  if (contents.length === 0) throw new AgentError("EMPTY", "Gemini: there was no message to send.");

  const system =
    buildSystemPrompt({ ...context, allowedTools: undefined }, now()) +
    "\nTools are not available in this reply, so answer directly.";
  const body = JSON.stringify({ contents, systemInstruction: { parts: [{ text: system }] } });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  let response: Response;
  try {
    response = await fetchImpl(GEMINI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", [GEMINI_KEY_HEADER]: apiKey },
      body,
      signal: controller.signal,
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "AbortError";
    const detail = error instanceof Error ? error.message : String(error);
    logFailure("none", detail);
    throw new AgentError(
      timedOut ? "TIMEOUT" : "PROVIDER_ERROR",
      timedOut ? "Gemini took longer than 30 seconds to answer." : `Couldn't reach Gemini: ${detail}`,
    );
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text().catch(() => "");
  if (!response.ok) {
    logFailure(response.status, text);
    const real = errorFromBody(text);
    const code =
      response.status === 429
        ? "RATE_LIMITED"
        : response.status === 401 || response.status === 403
          ? "UNAUTHORIZED"
          : response.status === 402
            ? "QUOTA"
            : "PROVIDER_ERROR";
    throw new AgentError(code, `Gemini error (HTTP ${response.status}): ${real}`, response.status);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    logFailure(response.status, text);
    throw new AgentError("PROVIDER_ERROR", `Gemini sent a reply that isn't JSON: ${text.slice(0, 300)}`, response.status);
  }
  const gparts = (parsed as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> })
    ?.candidates?.[0]?.content?.parts ?? [];
  const reply = gparts.filter((p) => typeof p.text === "string" && p.thought !== true).map((p) => p.text).join("");
  if (typeof reply !== "string" || !reply.trim()) {
    logFailure(response.status, text);
    throw new AgentError(
      "EMPTY",
      `Gemini returned no text (HTTP ${response.status}). Response: ${text.slice(0, 400)}`,
      response.status,
    );
  }
  return { type: "final", text: reply.trim(), model: GEMINI_MODEL, appended: [], trace: [] };
}


// ---------------------------------------------------------------------------
// Tool use (function calling) through the same loop as the other providers.

type Part = Record<string, unknown>;
type RichContent = { role: "user" | "model"; parts: Part[] };

/** Gemini 3 insists on a signature for earlier tool calls; this documented value skips the check when we have none. */
const SKIP_SIGNATURE = "skip_thought_signature_validator";

/** Convert the loop's messages (with tool calls and results) into Gemini contents. */
export function toGeminiAgentContents(messages: WireMessage[]): RichContent[] {
  const out: RichContent[] = [];
  const push = (role: "user" | "model", parts: Part[]) => {
    if (parts.length === 0) return;
    const last = out[out.length - 1];
    if (last && last.role === role) last.parts.push(...parts);
    else out.push({ role, parts });
  };
  for (const m of messages) {
    if (m.role === "user") {
      const extra = textPartOf(m.attachments);
      const text = extra ? `${m.content}\n\n${extra}` : m.content;
      const files: Part[] = (m.attachments ?? [])
        .filter((a) => (a.kind === "image" || a.kind === "pdf") && a.data)
        .map((a) => ({ inlineData: { mimeType: a.kind === "pdf" ? "application/pdf" : a.mime, data: a.data } }));
      const parts: Part[] = [...files];
      if (text.trim()) parts.push({ text });
      push("user", parts);
    } else if (m.role === "assistant") {
      const parts: Part[] = [];
      if (m.content.trim()) parts.push({ text: m.content });
      for (const c of m.toolCalls ?? []) {
        let args: unknown = {};
        try {
          args = JSON.parse(c.arguments || "{}");
        } catch {
          args = {};
        }
        parts.push({ functionCall: { name: c.name, args }, thoughtSignature: c.signature ?? SKIP_SIGNATURE });
      }
      push("model", parts);
    } else {
      let response: unknown;
      try {
        response = JSON.parse(m.content);
      } catch {
        response = { result: m.content };
      }
      if (typeof response !== "object" || response === null || Array.isArray(response)) response = { result: response };
      push("user", [{ functionResponse: { name: m.name, response } }]);
    }
  }
  while (out.length && out[0].role === "model") out.shift();
  return out;
}

type ToolDefs = Parameters<ModelCaller>[0]["tools"];

export function toGeminiTools(defs: ToolDefs) {
  if (defs.length === 0) return undefined;
  return [
    {
      functionDeclarations: defs.map((d) => {
        const params = d.function.parameters as { properties?: Record<string, unknown>; required?: string[] };
        const hasParams = params.properties && Object.keys(params.properties).length > 0;
        const decl: Record<string, unknown> = { name: d.function.name, description: d.function.description };
        if (hasParams) {
          decl.parameters = {
            type: "object",
            properties: params.properties,
            ...(params.required && params.required.length ? { required: params.required } : {}),
          };
        }
        return decl;
      }),
    },
  ];
}

/** Read text and tool calls from a Gemini reply. */
export function parseGeminiAgentReply(data: unknown): { text: string; calls: ToolCall[] } {
  const parts = (data as { candidates?: Array<{ content?: { parts?: Part[] } }> })?.candidates?.[0]?.content?.parts ?? [];
  let text = "";
  const calls: ToolCall[] = [];
  for (const p of parts) {
    if (typeof p.text === "string" && p.thought !== true) text += p.text;
    const fc = p.functionCall as { name?: string; args?: unknown } | undefined;
    if (fc?.name) {
      calls.push({
        id: `gem-${Date.now().toString(36)}-${calls.length}`,
        name: fc.name,
        arguments: JSON.stringify(fc.args ?? {}),
        signature: typeof p.thoughtSignature === "string" ? p.thoughtSignature : undefined,
      });
    }
  }
  return { text: text.trim(), calls: calls.slice(0, 4) };
}

/** A model caller for runAgentStep that speaks Gemini's native protocol, with tools. */
export function geminiModelCaller(
  rawKey: string,
  fetchImpl: typeof fetch = fetch,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): ModelCaller {
  return async ({ system, messages, tools }): Promise<ModelReply> => {
    const apiKey = rawKey.trim();
    if (!apiKey) throw new AgentError("UNAUTHORIZED", "Gemini: no API key is saved.");
    const contents = toGeminiAgentContents(messages);
    if (contents.length === 0) throw new AgentError("EMPTY", "Gemini: there was no message to send.");
    const bodyObj: Record<string, unknown> = { contents, systemInstruction: { parts: [{ text: system }] }, generationConfig: { maxOutputTokens: 8192 } };
    const decl = toGeminiTools(tools);
    if (decl) bodyObj.tools = decl;
    const body = JSON.stringify(bodyObj);

    let lastError: AgentError | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30_000);
      let response: Response;
      try {
        response = await fetchImpl(GEMINI_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", [GEMINI_KEY_HEADER]: apiKey },
          body,
          signal: controller.signal,
        });
      } catch (error) {
        const timedOut = error instanceof Error && error.name === "AbortError";
        const detail = error instanceof Error ? error.message : String(error);
        logFailure("none", detail);
        throw new AgentError(
          timedOut ? "TIMEOUT" : "PROVIDER_ERROR",
          timedOut ? "Gemini took longer than 30 seconds to answer." : `Couldn't reach Gemini: ${detail}`,
        );
      } finally {
        clearTimeout(timer);
      }
      const text = await response.text().catch(() => "");
      if (!response.ok) {
        logFailure(response.status, text);
        const real = errorFromBody(text);
        const code =
          response.status === 429
            ? "RATE_LIMITED"
            : response.status === 401 || response.status === 403
              ? "UNAUTHORIZED"
              : response.status === 402
                ? "QUOTA"
                : "PROVIDER_ERROR";
        lastError = new AgentError(code, `Gemini error (HTTP ${response.status}): ${real}`, response.status);
        // Busy servers (503 "high demand") usually clear within a second or two.
        if ((response.status === 503 || response.status === 500) && attempt < 2) {
          await sleep(900 * (attempt + 1));
          continue;
        }
        throw lastError;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        logFailure(response.status, text);
        throw new AgentError("PROVIDER_ERROR", `Gemini sent a reply that isn't JSON: ${text.slice(0, 300)}`, response.status);
      }
      const { text: reply, calls } = parseGeminiAgentReply(parsed);
      if (!reply && calls.length === 0) {
        logFailure(response.status, text);
        throw new AgentError("EMPTY", `Gemini returned no text (HTTP ${response.status}). Response: ${text.slice(0, 400)}`, response.status);
      }
      const finish = (parsed as { candidates?: Array<{ finishReason?: string }> })?.candidates?.[0]?.finishReason;
      return { content: reply, toolCalls: calls, model: GEMINI_MODEL, truncated: finish === "MAX_TOKENS" };
    }
    throw lastError ?? new AgentError("PROVIDER_ERROR", "Gemini request failed.");
  };
}
