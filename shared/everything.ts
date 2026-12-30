/**
 * "Everything about X": one question that looks across your notes, tasks, memories, saved chats and files on the phone and
 * shows what it found, grouped by where it lives. Local search only (no AI). Private notes are never read: the caller passes
 * open material only. Pure code, unit tested.
 */
import type { Passage } from "./evidence";

const SUBJECT = /^(?:(?:please )?(?:show me|find|tell me|give me|list|get me|gather) )?(?:(?:everything|all|anything)(?: (?:that )?(?:i|you|we) (?:have|know|wrote|saved))?|what do (?:i|you|we) have|all my stuff) (?:about|on|regarding|for|concerning) (.{2,80})$/i;
const NOT_A_THING = /^(?:me|myself|you|yourself|diablo|us|my life|my phone)$/i;

/** The thing asked about, or null when this is not an "everything about X" question. */
export function parseEverything(text: string): string | null {
  const t = String(text ?? "").trim().replace(/[?!.]+$/g, "");
  const m = SUBJECT.exec(t);
  const s = m?.[1]?.trim().replace(/^(?:my|the|our)\s+/i, "") ?? "";
  return s && !NOT_A_THING.test(s) ? s : null;
}

const GROUPS: { source: Passage["source"]; title: string }[] = [
  { source: "note", title: "Notes" },
  { source: "task", title: "Tasks" },
  { source: "memory", title: "Things I remember for you" },
  { source: "chat", title: "Earlier chats" },
  { source: "file", title: "Files" },
];

/** The answer: each place that has something, with the best passages, and a plain line when nothing was found. */
export function everythingText(subject: string, found: Passage[], perGroup = 4): string {
  if (!found.length) return `I looked through your notes, tasks, memories, chats and files and found nothing about ${subject}. Private notes are never searched.`;
  const blocks = GROUPS.map((g) => {
    const items = found.filter((p) => p.source === g.source);
    if (!items.length) return "";
    const lines = items.slice(0, perGroup).map((p) => `• ${g.source === "note" || g.source === "chat" || g.source === "file" ? `${p.title.slice(0, 50)}: ` : ""}${p.text.slice(0, 220)}`);
    const more = items.length > perGroup ? `\n  …and ${items.length - perGroup} more` : "";
    return `${g.title} (${items.length})\n${lines.join("\n")}${more}`;
  }).filter(Boolean);
  const where = GROUPS.filter((g) => found.some((p) => p.source === g.source)).length;
  return `Here is what I found about ${subject}, across ${where} place${where === 1 ? "" : "s"}. Private notes are never searched.\n\n${blocks.join("\n\n")}`;
}
