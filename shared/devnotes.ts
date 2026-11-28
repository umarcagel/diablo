/**
 * Notes on this phone: text, Markdown and Word files from any app, sorted into topics by simple, explainable rules.
 * Everything here is pure and runs on the phone. File text is untrusted data: it is only ever matched against word lists.
 */
import { parentOf } from "./files";

export type DeviceNote = { path: string; name: string; size: number; modified: number; text: string; read: boolean };
export type TopicId = "money" | "shopping" | "work" | "travel" | "study" | "ideas" | "lists" | "chats" | "other";

export const TOPIC_NAMES: Record<TopicId, string> = {
  money: "Money",
  shopping: "Shopping",
  work: "Work",
  travel: "Travel and plans",
  study: "Study",
  ideas: "Ideas and writing",
  lists: "Lists and to-dos",
  chats: "Chats",
  other: "Other",
};
export const TOPIC_ORDER: TopicId[] = ["work", "money", "shopping", "travel", "study", "ideas", "lists", "chats", "other"];

const WORDS: Record<Exclude<TopicId, "chats" | "other">, string[]> = {
  money: ["invoice", "receipt", "payment", "paid", "salary", "budget", "bank", "transfer", "naira", "debt", "loan", "price", "quote", "expense", "profit", "balance", "tax", "rent"],
  shopping: ["buy", "shopping", "grocery", "groceries", "market", "store", "order", "cart", "wishlist", "supermarket"],
  work: ["meeting", "project", "client", "report", "deadline", "customer", "contract", "proposal", "office", "team", "agenda", "manager", "staff", "solar", "install"],
  travel: ["flight", "hotel", "ticket", "trip", "travel", "visa", "booking", "itinerary", "airport", "journey", "event", "wedding", "appointment"],
  study: ["lecture", "exam", "course", "chapter", "homework", "assignment", "lesson", "study", "notes on", "revision", "school", "quran", "sermon", "tafsir"],
  ideas: ["idea", "ideas", "draft", "story", "poem", "plan for", "thoughts", "brainstorm", "concept", "app idea", "feature"],
  lists: ["todo", "to-do", "to do", "checklist", "remember to", "must do", "list of", "tasks"],
};

export function isNoteName(name: string): boolean {
  const n = name.toLowerCase();
  if (n.startsWith(".")) return false;
  if (!/\.(txt|md|docx)$/.test(n)) return false;
  return !/^(readme|license|licence|changelog|notice|copying|requirements|robots)\b/.test(n);
}

export const titleOf = (name: string): string => name.replace(/\.(txt|md|docx)$/i, "").replace(/[_]+/g, " ").trim() || name;

export function excerptOf(text: string, n = 160): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

const count = (hay: string, w: string): number => {
  let c = 0;
  let i = hay.indexOf(w);
  while (i >= 0 && c < 20) {
    c++;
    i = hay.indexOf(w, i + w.length);
  }
  return c;
};

/** The best-fitting topic and the words that decided it, so Diablo can say why. */
export function topicOf(n: Pick<DeviceNote, "path" | "name" | "text">): { topic: TopicId; why: string[] } {
  const p = n.path.toLowerCase();
  if (p.includes("whatsapp") || /^whatsapp chat/i.test(n.name) || /^chat with /i.test(n.name)) return { topic: "chats", why: ["from a chat export"] };
  const name = n.name.toLowerCase();
  const text = n.text.toLowerCase().slice(0, 3000);
  let best: TopicId = "other";
  let bestScore = 0;
  let bestWhy: string[] = [];
  for (const id of Object.keys(WORDS) as (keyof typeof WORDS)[]) {
    let score = 0;
    const hits: string[] = [];
    for (const w of WORDS[id]) {
      const inName = name.includes(w) ? 3 : 0;
      const inText = count(text, w);
      if (inName + inText > 0) {
        score += inName + Math.min(inText, 4);
        hits.push(w);
      }
    }
    // A text that is mostly short lines, many starting with a dash or a number, is a list.
    if (id === "lists") {
      const lines = n.text.split("\n").map((l) => l.trim()).filter(Boolean);
      const bullets = lines.filter((l) => /^([-*•]|\d+[.)]|\[[ x]\])\s/.test(l)).length;
      if (lines.length >= 3 && bullets / lines.length >= 0.5) {
        score += 3;
        hits.push("bulleted lines");
      }
    }
    if (score > bestScore) {
      best = id;
      bestScore = score;
      bestWhy = hits.slice(0, 3);
    }
  }
  return bestScore >= 2 ? { topic: best, why: bestWhy } : { topic: "other", why: [] };
}

export type Classified = DeviceNote & { title: string; topic: TopicId; why: string[]; folder: string };

export function classify(notes: DeviceNote[]): Classified[] {
  return notes
    .filter((n) => isNoteName(n.name))
    .filter((n) => !n.read || n.text.trim().length >= 15) // empty or unreadable files are not notes
    .map((n) => ({ ...n, title: titleOf(n.name), folder: parentOf(n.path), ...topicOf(n) }));
}

export function topicCounts(list: Classified[]): { topic: TopicId; label: string; count: number }[] {
  return TOPIC_ORDER.map((t) => ({ topic: t, label: TOPIC_NAMES[t], count: list.filter((n) => n.topic === t).length })).filter((x) => x.count > 0);
}

/** Every word must appear in the name, folder or the text read. Newest first. */
export function searchDeviceNotes(list: Classified[], query: string, topic?: TopicId): Classified[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length >= 2).slice(0, 6);
  return list
    .filter((n) => !topic || n.topic === topic)
    .filter((n) => {
      const hay = `${n.name} ${n.folder} ${n.text}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => b.modified - a.modified);
}

export const TIDY_ROOT = "Documents/Diablo Notes by topic";

/** Which files go in which topic folder when making a tidy copy. Originals are never touched. */
export function tidyPlan(list: Classified[], root = TIDY_ROOT): { folder: string; label: string; paths: string[] }[] {
  const out: { folder: string; label: string; paths: string[] }[] = [];
  for (const t of TOPIC_ORDER) {
    const paths = list.filter((n) => n.topic === t && !n.path.startsWith(`${root}/`)).map((n) => n.path);
    if (paths.length) out.push({ folder: `${root}/${TOPIC_NAMES[t]}`, label: TOPIC_NAMES[t], paths });
  }
  return out;
}

export function describeNotes(list: Classified[], max = 25): string {
  if (!list.length) return "No notes found.";
  return list
    .slice(0, max)
    .map((n) => `${n.path} — ${TOPIC_NAMES[n.topic]}${n.text ? ` — ${excerptOf(n.text, 120)}` : ""}`)
    .join("\n");
}

/** Only files changed recently are scanned for tasks, so old files never flood the inbox. Chats are skipped. */
export function recentForTasks(list: Classified[], sinceMs: number, max = 40): Classified[] {
  return list.filter((n) => n.topic !== "chats" && n.modified > sinceMs).slice(0, max);
}
