/**
 * Diablo's own material: what it did (activity log), your notes and tasks, and the file index. This file is the pure part:
 * understanding questions about your own activity, a local "search everything" command, and picking the few snippets
 * that are worth giving the AI. Private notes never get here (callers pass openNotes only) and anything that looks private
 * (cards, PINs, passwords, keys) is dropped from snippets.
 */
import { isPrivate } from "./brain/private";

export type ActivityLite = { at: string; tool: string; ok: boolean; summary: string };
const DAY = 86_400_000;
const startOfDay = (t: number): number => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const clock = (iso: string): string => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const dayName = (iso: string, now: number): string => {
  const d = startOfDay(Date.parse(iso)), t = startOfDay(now);
  return d === t ? "today" : d === t - DAY ? "yesterday" : new Date(iso).toLocaleDateString([], { weekday: "long", day: "numeric", month: "short" });
};

export type ActivityQuery = { kind: "span"; from: number; to: number; label: string } | { kind: "last"; words: string[] };

const STOP = new Set("the a an my me i did do does when was is it to of on in at for and with have has had last time that this what ever really actually".split(" "));
export const words = (s: string): string[] => (s.toLowerCase().match(/[a-z0-9']{3,}/g) ?? []).filter((w) => !STOP.has(w));

/** "what did I do today/yesterday/this week", "when did I last send a file". Null for everything else. */
export function parseActivityQuestion(input: string, now: number): ActivityQuery | null {
  const t = String(input ?? "").trim().toLowerCase().replace(/[?.!]+$/, "");
  const today = startOfDay(now);
  const span = /^(?:what|which things|show me what)(?: all)? (?:did|have|has) (?:i|you|we|diablo)(?: been)?(?: do| done| did| work(?:ed)? on| use[d]?)?(?: with you)?(?: (today|yesterday|this week|last week|this morning|so far today|earlier today))?$/.exec(t) ?? /^(?:what|which things) (?:did|have) (?:you|we) (?:do|done)(?: for me)?(?: (today|yesterday|this week|last week))?$/.exec(t) ?? /^(?:my|show my|show me my|what(?:'s| is) my) (?:recent )?activity(?: (today|yesterday|this week|last week))?$/.exec(t);
  if (span) {
    const w = span[1] ?? "today";
    if (/today|morning|so far|earlier/.test(w)) return { kind: "span", from: today, to: now + 1, label: "today" };
    if (w === "yesterday") return { kind: "span", from: today - DAY, to: today, label: "yesterday" };
    if (w === "this week") return { kind: "span", from: today - 6 * DAY, to: now + 1, label: "in the last 7 days" };
    return { kind: "span", from: today - 13 * DAY, to: today - 6 * DAY, label: "the week before" };
  }
  const last = /^when (?:did|was) (?:i|we|you)(?: last| most recently)? (.{3,60})$/.exec(t) ?? /^(?:when|what time) was the last time (?:i|we|you) (.{3,60})$/.exec(t) ?? /^did (?:i|we|you) (.{3,60})$/.exec(t);
  if (last) { const w = words(last[1]); return w.length ? { kind: "last", words: w } : null; }
  return null;
}

export function answerActivity(q: ActivityQuery, log: ActivityLite[], now: number): string {
  if (!log.length) return "My activity log is empty so far: it fills as I do things for you.";
  if (q.kind === "span") {
    const mine = log.filter((e) => { const t = Date.parse(e.at); return t >= q.from && t < q.to; });
    if (!mine.length) return `I have nothing in my activity log for ${q.label}.`;
    const lines = mine.slice(-15).map((e) => `• ${clock(e.at)} ${e.summary}${e.ok ? "" : " (did not work)"}`);
    return `Here is what I did for you ${q.label} (${mine.length}):\n${lines.join("\n")}`;
  }
  const hits = log.filter((e) => { const h = `${e.summary} ${e.tool}`.toLowerCase().replace(/_/g, " "); return q.words.some((w) => h.includes(w.replace(/(ed|ing|s)$/, ""))); });
  if (!hits.length) return `I can't find that in my activity log (it only holds what I did with my tools, the latest ${log.length}).`;
  const e = hits[hits.length - 1];
  return `The last time was ${dayName(e.at, now)} at ${clock(e.at)}: ${e.summary}.`;
}

/** "search my notes for solar", "find invoice in my files", "look for the school fees everywhere". Null otherwise, so normal chat is never taken over. */
export function parseSearchCommand(input: string): { q: string; scope: "everything" | "files" | "notes" | "tasks" } | null {
  const t = String(input ?? "").trim().replace(/[?.!]+$/, "");
  const scopeOf = (w: string): "everything" | "files" | "notes" | "tasks" => (/note/i.test(w) ? "notes" : /task|todo|to-do/i.test(w) ? "tasks" : /file|document|folder|download/i.test(w) ? "files" : "everything");
  let m = /^(?:please )?(?:search|look|check|find|look up)(?: through| in| across)? (?:all )?(?:of )?(?:my |the )?(phone|notes|files|documents|tasks|everything|whole phone)(?: for| about)? (.{2,80})$/i.exec(t);
  if (m) return { q: m[2].trim(), scope: scopeOf(m[1]) };
  m = /^(?:please )?(?:search|look for|look up|find|check for) (.{2,80}?) (?:in|on|across|through|inside) (?:all )?(?:of )?(?:my |the )?(phone|notes|files|documents|tasks|everything|whole phone)$/i.exec(t);
  if (m) return { q: m[1].trim(), scope: scopeOf(m[2]) };
  m = /^(?:please )?(?:search|look for|look up|find) (.{2,80}?) everywhere$/i.exec(t);
  return m ? { q: m[1].trim(), scope: "everything" } : null;
}

export type Snippet = { source: "note" | "task" | "activity"; title: string; text: string };

/** A question that is about the person's own things, so their material may help answer it. */
export const aboutOwnStuff = (q: string): boolean => /\b(?:my|mine|i|i've|i'd|we|our|did i|last time|earlier|remind|note|notes|task|tasks|file|files|document|saved|wrote|told you)\b/i.test(q) && words(q).length > 0;

/** At most three short snippets worth giving the AI for this question. Nothing that looks private; nothing without a word in common. */
export function pickSnippets(question: string, sources: { notes: { title: string; text: string }[]; tasks: { title: string }[]; activity: ActivityLite[] }, max = 3): Snippet[] {
  if (isPrivate(question) || !aboutOwnStuff(question)) return [];
  const qw = new Set(words(question).filter((w) => w.length >= 4));
  if (!qw.size) return [];
  const score = (text: string): number => { let n = 0; for (const w of new Set(words(text))) if (qw.has(w)) n++; return n; };
  const all: (Snippet & { s: number })[] = [
    ...sources.notes.map((n) => ({ source: "note" as const, title: n.title, text: n.text.replace(/\s+/g, " ").slice(0, 180), s: score(`${n.title} ${n.text}`) * 2 })),
    ...sources.tasks.map((t) => ({ source: "task" as const, title: t.title, text: "", s: score(t.title) * 2 })),
    ...sources.activity.slice(-60).map((a) => ({ source: "activity" as const, title: a.summary, text: "", s: score(a.summary) })),
  ];
  return all.filter((x) => x.s > 0 && !isPrivate(`${x.title} ${x.text}`)).sort((a, b) => b.s - a.s).slice(0, max).map(({ s: _s, ...rest }) => rest);
}

export const snippetLine = (s: Snippet): string => (s.source === "note" ? `From your note “${s.title.slice(0, 50)}”: ${s.text}` : s.source === "task" ? `Your task: ${s.title.slice(0, 100)}` : `Earlier I did: ${s.title.slice(0, 100)}`);
