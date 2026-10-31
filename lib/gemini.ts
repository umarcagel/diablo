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
import { AgentError, buildSystemPrompt, type AgentContext } from "../server/agent/run";
import { GEMINI_KEY_HEADER, GEMINI_MODEL, GEMINI_URL } from "../shared/gemini";
import type { AgentStepResult, WireMessage } from "../shared/agent-tools";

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
  const reply = (parsed as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> })
    ?.candidates?.[0]?.content?.parts?.[0]?.text;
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
