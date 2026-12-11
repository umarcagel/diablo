/** What you can do with a chat message (long-press). Pure helpers, unit tested. */
export type MessageAction = "pin" | "copy" | "read" | "share" | "phone" | "note" | "task" | "remind-hour" | "remind-morning";

export const MESSAGE_ACTIONS: { id: MessageAction; label: string; icon: string }[] = [
  { id: "pin", label: "Pin", icon: "push-pin" },
  { id: "read", label: "Read aloud", icon: "volume-up" },
  { id: "note", label: "Save as note", icon: "sticky-note-2" },
  { id: "task", label: "Make a task", icon: "checklist" },
  { id: "remind-hour", label: "Remind me in 1 hour", icon: "alarm" },
  { id: "remind-morning", label: "Remind me tomorrow morning", icon: "wb-sunny" },
  { id: "phone", label: "Send to my other phone", icon: "smartphone" },
  { id: "share", label: "Share", icon: "share" },
  { id: "copy", label: "Copy", icon: "content-copy" },
];

/** Without the "📎 file" lines the app adds to messages, and without extra blank space. */
export function plainText(text: string): string {
  return text
    .split("\n")
    .filter((l) => !l.trim().startsWith("📎"))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const firstLine = (text: string) => plainText(text).split("\n").find((l) => l.trim()) ?? "";
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Short title for a note, task or reminder made from a message. */
export function titleFrom(text: string): string {
  return clip(firstLine(text).replace(/^[#*\-\s>]+/, "").trim() || "From chat", 60);
}

/** Minutes from `now` until the next 9:00 in the morning (tomorrow, or today if it is still before 6:00). */
export function minutesToMorning(now: Date): number {
  const target = new Date(now);
  target.setHours(9, 0, 0, 0);
  if (now.getHours() >= 6) target.setDate(target.getDate() + 1);
  return Math.max(1, Math.round((target.getTime() - now.getTime()) / 60_000));
}
