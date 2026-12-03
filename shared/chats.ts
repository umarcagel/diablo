/** Saved chats: pure helpers (titles, previews, search, ordering). Storage lives in lib/chats.ts. */
import type { StoredMessage } from "./backup";

export type ChatMeta = { id: string; title: string; preview: string; updatedAt: string; count: number };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const tidy = (s: string) =>
  s
    .split("\n")
    .filter((l) => !l.trim().startsWith("📎"))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

/** Real messages only: tool lines and errors are not part of what a chat is about. */
const spoken = (messages: StoredMessage[]) => messages.filter((m) => m.kind !== "tool" && m.kind !== "error" && tidy(m.text));

/** A chat is worth saving once the person has said something. */
export function worthSaving(messages: StoredMessage[]): boolean {
  return messages.some((m) => m.role === "user" && tidy(m.text));
}

export function chatTitle(messages: StoredMessage[]): string {
  const first = spoken(messages).find((m) => m.role === "user");
  return first ? clip(tidy(first.text), 48) : "Chat";
}

export function chatPreview(messages: StoredMessage[]): string {
  const list = spoken(messages);
  const last = list[list.length - 1];
  return last ? clip(tidy(last.text), 90) : "";
}

export function makeMeta(id: string, messages: StoredMessage[], title?: string): ChatMeta {
  const stamp = messages.length ? messages[messages.length - 1].createdAt : new Date().toISOString();
  return { id, title: title?.trim() || chatTitle(messages), preview: chatPreview(messages), updatedAt: stamp, count: spoken(messages).length };
}

/** Newest first. */
export function sortChats(list: ChatMeta[]): ChatMeta[] {
  return [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function upsertMeta(list: ChatMeta[], meta: ChatMeta): ChatMeta[] {
  return sortChats([...list.filter((c) => c.id !== meta.id), meta]);
}

/** Every word of the query must appear in the text (any order, any case). */
export function matchesQuery(text: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = text.toLowerCase();
  return words.every((w) => hay.includes(w));
}

export function parseIndex(raw: unknown): ChatMeta[] {
  if (!Array.isArray(raw)) return [];
  return sortChats(
    raw.filter(
      (c): c is ChatMeta =>
        !!c && typeof c.id === "string" && typeof c.title === "string" && typeof c.updatedAt === "string" && typeof c.count === "number",
    ).map((c) => ({ ...c, preview: typeof c.preview === "string" ? c.preview : "" })),
  );
}

/** "Today", "Yesterday", or the date. */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(now) - start(d)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}
