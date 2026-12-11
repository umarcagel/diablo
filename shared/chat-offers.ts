/** Small helpers for the chat screen: the status line, examples that rotate, phone voice phrases and one-time tips. Pure, unit tested. */

export type Status = { phones: number; pcs: number; waiting: number; failed: number; tasksToday: number; fromPhone: number };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Real numbers for the empty chat, e.g. "Other phone connected · 2 waiting to send · 3 tasks today". Empty when there is nothing worth saying. */
export function statusLine(s: Status): string {
  const parts: string[] = [];
  if (s.phones > 0) parts.push(s.phones === 1 ? "Other phone connected" : `${s.phones} phones connected`);
  if (s.pcs > 0) parts.push(s.pcs === 1 ? "PC connected" : `${s.pcs} PCs connected`);
  if (s.waiting > 0) parts.push(`${s.waiting} waiting to send`);
  if (s.failed > 0) parts.push(`${s.failed} stuck`);
  if (s.fromPhone > 0) parts.push(`${plural(s.fromPhone, "new item")} received`);
  if (s.tasksToday > 0) parts.push(`${plural(s.tasksToday, "task")} today`);
  return parts.join(" · ");
}

export type Example = { id: string; feature: string; text: string };

/** Things Diablo can do, each tied to a feature so ones the person already used can be skipped. */
export const EXAMPLES: readonly Example[] = [
  { id: "phone-send", feature: "phone", text: "Send this to my other phone" },
  { id: "phone-ring", feature: "ring", text: "Ring my other phone" },
  { id: "alarm", feature: "alarm", text: "Wake me at 6:30" },
  { id: "tasks", feature: "tasks", text: "What's on my tasks today?" },
  { id: "note", feature: "notes", text: "Save a note: call the supplier on Monday" },
  { id: "files", feature: "files", text: "Find my biggest videos" },
  { id: "apk", feature: "files", text: "Show my old install files" },
  { id: "search", feature: "search", text: "Search my notes for solar quote" },
  { id: "remind", feature: "alarm", text: "Remind me in 1 hour to call back" },
];

/** Up to `n` examples, leaving out features already used, starting at a rotating place so they change. */
export function pickExamples(used: string[], n: number, seed: number): Example[] {
  const fresh = EXAMPLES.filter((e) => !used.includes(e.feature));
  const pool = fresh.length >= n ? fresh : EXAMPLES;
  const out: Example[] = [];
  for (let i = 0; i < pool.length && out.length < n; i++) out.push(pool[(Math.abs(seed) + i) % pool.length]);
  return out;
}

export type PhoneCommand = "ring" | "send-last" | "open";

/** Spoken or typed phrases for the other phone. Only whole short phrases match so normal chat is never taken over. */
export function phoneCommand(text: string): PhoneCommand | null {
  const t = text.toLowerCase().replace(/[.!?,]+/g, " ").replace(/\s+/g, " ").trim();
  const phone = "(?:my )?(?:other |second )?phone";
  if (new RegExp(`^(?:please )?(?:ring|find|call my) ${phone}$`).test(t) || new RegExp(`^where(?:'s| is) ${phone}$`).test(t)) return "ring";
  if (new RegExp(`^(?:please )?send (?:this|that|it|the last (?:message|answer|reply)) to ${phone}$`).test(t)) return "send-last";
  if (new RegExp(`^(?:open|show) ${phone}$`).test(t)) return "open";
  return null;
}

export type Tip = { id: string; text: string };

/** One tip at a time, each shown once. `dismissed` holds the ids already closed. */
export function nextTip(c: { phones: number; pcs: number; notes: number; dismissed: string[] }): Tip | null {
  const all: Tip[] = [];
  if (c.notes > 0 && c.phones > 0) all.push({ id: "tip-note-phone", text: "Tip: open a note, then Send to my other phone, or long-press any message and choose Send to my other phone." });
  if (c.notes > 0 && c.phones + c.pcs === 0) all.push({ id: "tip-add-phone", text: "Tip: connect your other phone or your PC once (Menu → Data → My other phone) and your notes and files can go across with one tap." });
  if (c.phones > 0 && c.pcs === 0) all.push({ id: "tip-pc", text: "Tip: you can also open your notes and files on your PC. Menu → Data → My other phone → Add a PC." });
  return all.find((t) => !c.dismissed.includes(t.id)) ?? null;
}
