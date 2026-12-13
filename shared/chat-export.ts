/** Turn stored messages into readable day-by-day transcripts (the chat library). Pure and unit tested. */
import type { StoredMessage } from "./backup";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const p2 = (n: number) => (n < 10 ? `0${n}` : String(n));

/** Local calendar day of a message, as YYYY-MM-DD. */
export function dayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "unknown-date";
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

export function groupByDay(messages: StoredMessage[]): Map<string, StoredMessage[]> {
  const out = new Map<string, StoredMessage[]>();
  const seen = new Set<string>();
  for (const m of [...messages].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    const k = dayKey(m.createdAt);
    out.set(k, [...(out.get(k) ?? []), m]);
  }
  return out;
}

export function formatDay(day: string, messages: StoredMessage[]): string {
  const [y, mo, d] = day.split("-").map(Number);
  const date = new Date(y, (mo ?? 1) - 1, d ?? 1);
  const title = Number.isNaN(date.getTime()) ? day : `${DAYS[date.getDay()]}, ${d} ${MONTHS[date.getMonth()]} ${y}`;
  const lines = [`Diablo AI chat: ${title}`, ""];
  for (const m of messages) {
    if (m.kind === "error") continue;
    const t = new Date(m.createdAt);
    const time = Number.isNaN(t.getTime()) ? "" : `${p2(t.getHours())}:${p2(t.getMinutes())} `;
    if (m.kind === "tool") {
      lines.push(`${time}(action) ${m.text}`, "");
      continue;
    }
    const who = m.role === "user" ? "You" : "Diablo AI";
    lines.push(`${time}${who}${m.kind === "voice" ? " (voice)" : ""}:`, m.text.trim(), "");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

/** A whole chat as one readable text: a title line, then each day in order. */
export function formatChat(title: string, messages: StoredMessage[]): string {
  const days = groupByDay(messages);
  const parts: string[] = [];
  for (const [day, list] of days) parts.push(formatDay(day, list).trimEnd());
  const head = title.trim() ? `${title.trim()}\n${"=".repeat(Math.min(40, title.trim().length))}\n\n` : "";
  return `${head}${parts.join("\n\n")}\n`;
}
