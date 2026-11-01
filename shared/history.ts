/**
 * The chat history sent with each request. Short on purpose (every message costs credits):
 * the last few messages in full, plus a one-line digest of what the user asked earlier.
 */
import type { WireMessage } from "./agent-tools";

type Msg = { role: "user" | "assistant"; text: string; kind: string };

export const KEEP_MESSAGES = 10;
const MAX_ASSISTANT_CHARS = 700;
const DIGEST_ITEMS = 8;
const DIGEST_CHARS = 80;

export function digestOf(older: Msg[]): string {
  const asked = older
    .filter((m) => m.role === "user" && m.text.trim())
    .slice(-DIGEST_ITEMS)
    .map((m) => {
      const t = m.text.replace(/\s+/g, " ").trim();
      return t.length > DIGEST_CHARS ? `${t.slice(0, DIGEST_CHARS - 1)}…` : t;
    });
  return asked.length ? `[Earlier in this chat the user said: ${asked.map((a) => `"${a}"`).join("; ")}]` : "";
}

export function buildHistory(list: Msg[], keep = KEEP_MESSAGES): WireMessage[] {
  const usable = list.filter((m) => m.kind === "text" || m.kind === "voice");
  const recent = usable.slice(-keep);
  const digest = digestOf(usable.slice(0, Math.max(0, usable.length - keep)));
  const wire: WireMessage[] = recent.map((m) =>
    m.role === "user"
      ? { role: "user" as const, content: m.text }
      : {
          role: "assistant" as const,
          content: m.text.length > MAX_ASSISTANT_CHARS ? `${m.text.slice(0, MAX_ASSISTANT_CHARS)}…` : m.text,
        },
  );
  if (digest) {
    if (wire[0]?.role === "user") wire[0] = { role: "user", content: `${digest}\n${wire[0].content}` };
    else wire.unshift({ role: "user", content: digest });
  }
  return wire;
}
