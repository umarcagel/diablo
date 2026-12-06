/**
 * Notes on this phone: text, Markdown and Word files from any app, sorted into topics by simple, explainable rules.
 * Everything here is pure and runs on the phone. File text is untrusted data: it is only ever matched against word lists.
 */
import { parentOf } from "./files";

export type DeviceNote = { path: string; name: string; size: number; modified: number; text: string; read: boolean };
export type TopicId = "money" | "business" | "shopping" | "work" | "letters" | "travel" | "study" | "ideas" | "lists" | "chats" | "other";
export type SourceId = "whatsapp" | "telegram" | "downloads" | "documents" | "notes" | "other";
export const SOURCE_NAMES: Record<SourceId, string> = { whatsapp: "WhatsApp", telegram: "Telegram", downloads: "Downloads", documents: "Documents", notes: "Notes apps", other: "Other" };
export const SOURCE_ORDER: SourceId[] = ["whatsapp", "telegram", "downloads", "documents", "notes", "other"];

/** Which app or folder a file came from, judged by its path only. */
export function sourceOf(path: string): SourceId {
  const p = path.toLowerCase();
  if (p.includes("whatsapp")) return "whatsapp";
  if (p.includes("telegram")) return "telegram";
  if (/(^|\/)(download|downloads)(\/|$)/.test(p)) return "downloads";
  const dir = p.split("/").slice(0, -1).join("/");
  if (/(samsung ?notes|colornote|simplenote|joplin|obsidian|inkpad|evernote)/.test(dir) || /(^|\/)notes?(\/|$)/.test(dir)) return "notes";
  if (/(^|\/)documents?(\/|$)/.test(p)) return "documents";
  return "other";
}

export const TOPIC_NAMES: Record<TopicId, string> = {
  money: "Money",
  business: "Business and stock",
  shopping: "Shopping",
  work: "Work",
  letters: "Letters and applications",
  travel: "Travel and plans",
  study: "Study",
  ideas: "Ideas and writing",
  lists: "Lists and to-dos",
  chats: "Chats",
  other: "Other",
};
export const TOPIC_ORDER: TopicId[] = ["work", "business", "money", "letters", "shopping", "travel", "study", "ideas", "lists", "chats", "other"];

const WORDS: Record<Exclude<TopicId, "chats" | "other">, string[]> = {
  money: ["invoice", "receipt", "payment", "paid", "salary", "budget", "bank", "transfer", "naira", "debt", "loan", "price", "quote", "expense", "profit", "balance", "tax", "rent", "account number", "₦"],
  shopping: ["buy", "shopping", "grocery", "groceries", "market", "store", "order", "cart", "wishlist", "supermarket"],
  business: ["inventory", "stock", "quotation", "supplier", "sales", "price list", "wholesale", "retail", "invoice no", "warehouse", "inverter", "battery", "solar", "panel", "kva", "pwm", "mppt", "customer order"],
  letters: ["dear sir", "dear madam", "sincerely", "yours faithfully", "application for", "cover letter", "curriculum vitae", "resume", "recommendation", "to whom it may concern", "regards"],
  work: ["meeting", "project", "client", "report", "deadline", "customer", "contract", "proposal", "office", "team", "agenda", "manager", "staff", "install", "training", "flier", "flyer", "portal", "app"],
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
  if (/^whatsapp chat/i.test(n.name) || /^chat with /i.test(n.name) || /^telegram chat/i.test(n.name)) return { topic: "chats", why: ["a saved conversation"] };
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

export type Classified = DeviceNote & { title: string; topic: TopicId; why: string[]; folder: string; source: SourceId };

export function classify(notes: DeviceNote[]): Classified[] {
  return notes
    .filter((n) => isNoteName(n.name))
    .filter((n) => !n.read || n.text.trim().length >= 15) // empty or unreadable files are not notes
    .map((n) => ({ ...n, title: titleOf(n.name), folder: parentOf(n.path), source: sourceOf(n.path), ...topicOf(n) }));
}

export function topicCounts(list: Classified[]): { topic: TopicId; label: string; count: number }[] {
  return TOPIC_ORDER.map((t) => ({ topic: t, label: TOPIC_NAMES[t], count: list.filter((n) => n.topic === t).length })).filter((x) => x.count > 0);
}

/** Every word must appear in the name, folder or the text read. Newest first. */
export function searchDeviceNotes(list: Classified[], query: string, topic?: TopicId, source?: SourceId): Classified[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length >= 2).slice(0, 6);
  return list
    .filter((n) => !topic || n.topic === topic)
    .filter((n) => !source || n.source === source)
    .filter((n) => {
      const hay = `${n.name} ${n.folder} ${n.text}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => b.modified - a.modified);
}

export const TIDY_ROOT = "Documents/Diablo Notes by topic";

export type TidyMode = "topic" | "topic-source" | "topic-month";
export const TIDY_MODES: { id: TidyMode; label: string; hint: string }[] = [
  { id: "topic", label: "By topic", hint: "Work, Money, Letters…" },
  { id: "topic-source", label: "By topic, then where it came from", hint: "Work / WhatsApp, Work / Downloads…" },
  { id: "topic-month", label: "By topic, then month", hint: "Work / 2026-11, Work / 2026-12…" },
];
const monthOf = (ms: number): string => (ms ? new Date(ms).toISOString().slice(0, 7) : "Undated");

/** Which files go in which folder when making a tidy copy. Originals are never touched. */
export function tidyPlan(list: Classified[], mode: TidyMode = "topic", root = TIDY_ROOT): { folder: string; label: string; paths: string[] }[] {
  const groups = new Map<string, { label: string; paths: string[] }>();
  for (const t of TOPIC_ORDER) {
    for (const n of list) {
      if (n.topic !== t || n.path.startsWith(`${root}/`)) continue;
      const sub = mode === "topic-source" ? SOURCE_NAMES[n.source] : mode === "topic-month" ? monthOf(n.modified) : "";
      const label = sub ? `${TOPIC_NAMES[t]} / ${sub}` : TOPIC_NAMES[t];
      const g = groups.get(label) ?? { label, paths: [] };
      g.paths.push(n.path);
      groups.set(label, g);
    }
  }
  return [...groups.values()].map((g) => ({ folder: `${root}/${g.label}`, label: g.label, paths: g.paths }));
}

/** Files you moved to another topic by hand win over the automatic guess. */
export function applyOverrides(list: Classified[], map: Record<string, TopicId>): Classified[] {
  return list.map((n) => (map[n.path] && map[n.path] !== n.topic ? { ...n, topic: map[n.path], why: ["you moved it here"] } : n));
}

export function parseOverrides(raw: string | null): Record<string, TopicId> {
  try {
    const o = JSON.parse(raw ?? "{}") as Record<string, string>;
    const ok = new Set<string>(TOPIC_ORDER);
    return Object.fromEntries(Object.entries(o).filter(([, v]) => ok.has(v))) as Record<string, TopicId>;
  } catch {
    return {};
  }
}

export function sourceCounts(list: Classified[]): { source: SourceId; label: string; count: number }[] {
  return SOURCE_ORDER.map((s) => ({ source: s, label: SOURCE_NAMES[s], count: list.filter((n) => n.source === s).length })).filter((x) => x.count > 0);
}

const fingerprint = (n: Classified): string => {
  const t = n.text.toLowerCase().replace(/\s+/g, " ").trim();
  return t.length >= 40 ? `t:${t.slice(0, 1500)}` : `n:${n.title.toLowerCase()}:${n.size}`;
};

/** Files with the same words inside (or the same name and size when there is little text). Newest first in each group. */
export function findDuplicates(list: Classified[]): Classified[][] {
  const by = new Map<string, Classified[]>();
  for (const n of list) {
    const k = fingerprint(n);
    by.set(k, [...(by.get(k) ?? []), n]);
  }
  return [...by.values()].filter((g) => g.length > 1).map((g) => g.sort((a, b) => b.modified - a.modified)).sort((a, b) => b.length - a.length);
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
  return list.filter((n) => n.topic !== "chats" && n.source !== "whatsapp" && n.source !== "telegram" && n.modified > sinceMs).slice(0, max);
}
