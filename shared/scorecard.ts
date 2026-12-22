/**
 * How Diablo compares with Claude, and the daily look at Claude's public pages.
 * Page text is only ever matched against the fixed words below. It is never given to an AI and never turned into actions,
 * so a page cannot tell Diablo to do anything (no prompt injection). Gaps are chosen from this list, not from page text.
 */
export type Status = "have" | "partly" | "missing";
export type Ability = { id: string; name: string; status: Status; note: string; keywords: string[]; fill?: string };

/** Pages Diablo may read. Fixed list; each host is checked again before fetching. */
export const WATCH_SITES: readonly string[] = ["https://www.anthropic.com/news", "https://docs.claude.com/en/release-notes/overview", "https://www.anthropic.com/claude"];
export const WATCH_HOSTS: readonly string[] = ["www.anthropic.com", "docs.claude.com", "support.claude.com", "claude.com"];
export const watchAllowed = (url: string): boolean => { try { const u = new URL(url); return u.protocol === "https:" && WATCH_HOSTS.includes(u.hostname); } catch { return false; } };

export const ABILITIES: readonly Ability[] = [
  { id: "chat", name: "Answering questions in plain language", status: "have", note: "through the AI you connect (Gemini, Groq, Mistral, OpenRouter)", keywords: ["conversation", "chat", "answers"] },
  { id: "voice", name: "Talking and listening", status: "have", note: "voice first, with a talking alarm", keywords: ["voice", "speech", "audio"] },
  { id: "notes", name: "Notes, tasks and reminders", status: "have", note: "private notes stay on the phone", keywords: ["notes", "tasks", "reminders", "memory"] },
  { id: "memory", name: "Remembering you across chats", status: "have", note: "its own knowledge store, shared only between your own devices", keywords: ["memory", "remember", "personalization"] },
  { id: "files", name: "Working with your files", status: "have", note: "find, tidy, zip, share, PDF tools on the phone; PC files too", keywords: ["files", "documents", "pdf", "upload"] },
  { id: "skills", name: "Skills (reusable abilities)", status: "partly", note: "small safe skills it learns or makes; no downloaded code", keywords: ["skills"] },
  { id: "automation", name: "Doing things on a schedule", status: "partly", note: "alarms, routines and recipes; no free-form scheduled agents", keywords: ["scheduled", "schedule", "automation", "routines"] },
  { id: "devices", name: "Working across your devices", status: "have", note: "phones and PC share files, notes, lessons and skills", keywords: ["desktop", "mobile", "devices", "sync"] },
  { id: "web", name: "Looking things up on the web", status: "partly", note: "weather, Wikipedia and word meanings from approved sites; a browser for reading pages", keywords: ["web search", "search the web", "browse", "browser"], fill: "tell me the weather in Lagos" },
  { id: "research", name: "Longer research and reports", status: "partly", note: "weekly notes and summaries; no multi-source research yet", keywords: ["research", "reports", "deep research"] },
  { id: "images", name: "Understanding pictures", status: "partly", note: "depends on the AI you connect; screenshots are reviewed", keywords: ["vision", "images", "screenshots"] },
  { id: "code", name: "Writing and running code", status: "missing", note: "cannot run code on the phone", keywords: ["code", "coding", "programming"] },
  { id: "computer", name: "Using a computer or browser for you", status: "partly", note: "PC remote control and a browser on request; off by default", keywords: ["computer use", "browser use", "agent"] },
  { id: "apps", name: "Connecting to other apps", status: "partly", note: "Google backup and GitHub sharing; no general app connectors", keywords: ["connectors", "integrations", "apps", "mcp"] },
  { id: "agents", name: "Working in the background on big tasks", status: "missing", note: "only short background study, no long multi-step jobs", keywords: ["background", "subagents", "agents", "long-running"] },
  { id: "documents", name: "Making documents and slides", status: "missing", note: "notes and PDF export only", keywords: ["slides", "presentations", "spreadsheets", "artifacts"] },
];

const strip = (html: string): string => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").toLowerCase();

/** How many times each ability's words appear in a page. Counting only. */
export function scan(html: string): Record<string, number> {
  const text = strip(String(html ?? "").slice(0, 400_000));
  const out: Record<string, number> = {};
  for (const a of ABILITIES) {
    let n = 0;
    for (const k of a.keywords) { let i = text.indexOf(k); while (i !== -1 && n < 999) { n++; i = text.indexOf(k, i + k.length); } }
    if (n) out[a.id] = n;
  }
  return out;
}
export const addMentions = (a: Record<string, number>, b: Record<string, number>): Record<string, number> => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = (o[k] ?? 0) + v; return o; };

export type WatchState = { last: number; seen: Record<string, number>; tried: Record<string, number>; lastScore: number };
export const emptyWatch = (): WatchState => ({ last: 0, seen: {}, tried: {}, lastScore: 0 });
export const DAY = 86_400_000;

/** Up to n abilities worth building a skill for: it has a ready request, is not fully there, not tried in 14 days, most mentioned first. */
export function pickGaps(seen: Record<string, number>, tried: Record<string, number>, filled: string[], now: number, n = 2): Ability[] {
  return ABILITIES.filter((a) => a.fill && a.status !== "have" && !filled.includes(a.id) && now - (tried[a.id] ?? 0) > 14 * DAY)
    .sort((a, b) => (seen[b.id] ?? 0) - (seen[a.id] ?? 0)).slice(0, n);
}

/** The honest comparison: what Diablo has, partly has, or lacks. A skill that fills an ability counts it as "partly" at least. */
export function scorecard(filled: string[]): { rows: Array<Ability & { shown: Status }>; have: number; partly: number; missing: number } {
  const rows = ABILITIES.map((a) => ({ ...a, shown: (filled.includes(a.id) && a.status === "missing" ? "partly" : a.status) as Status }));
  return { rows, have: rows.filter((r) => r.shown === "have").length, partly: rows.filter((r) => r.shown === "partly").length, missing: rows.filter((r) => r.shown === "missing").length };
}
export function scorecardText(filled: string[], seen: Record<string, number>): string {
  const s = scorecard(filled);
  const mark = { have: "✓", partly: "◐", missing: "✗" } as const;
  const hot = Object.entries(seen).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => ABILITIES.find((a) => a.id === id)?.name).filter(Boolean);
  return `Diablo and Claude, honestly: ${s.have} things Diablo does well, ${s.partly} partly, ${s.missing} not yet.\n${s.rows.map((r) => `${mark[r.shown]} ${r.name}: ${r.note}`).join("\n")}\nThe AI behind Diablo sets how smart the answers are. Skills can add abilities, but they cannot make that model better.${hot.length ? `\nMost talked about on Claude's public pages lately: ${hot.join(", ")}.` : ""}`;
}
export const isScorecardCommand = (text: string): boolean => /^(?:show |give me |what is |what's )?(?:my |the |your )?(?:claude )?(?:scorecard|score card)$|^how (?:do|are) you compare(?:d)? (?:to|with) claude$|^(?:are you|can you) (?:as good as|like) claude$|^diablo (?:vs|versus) claude$/.test(String(text ?? "").toLowerCase().replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim());
