/**
 * Diablo's score: a FIXED set of test tasks it is marked on every day, so progress (or a slip) shows as a number over time.
 * Everything here runs on the phone with no AI, no internet and no data of yours: the tasks are sentences and expected
 * answers written down in this file. The list only ever grows (never edit an old task to make the score look better); a
 * few tasks are deliberately ones Diablo does not manage yet, so the score can climb as Diablo learns.
 * Every run is kept for good (see lib/score.ts). Pure logic.
 */
import { FEATURES } from "./features";
import { understand } from "./intent";
import { routeOf } from "./routes";
import { starterSkills } from "./starter-skills";
import { matchSkill } from "./taught-skills";

export type Cat = "understand" | "route" | "leave" | "skills" | "features";
export const CATS: Record<Cat, string> = { understand: "Understanding sentences", route: "Finding the right feature", leave: "Leaving open questions to the AI", skills: "Starter skills", features: "Feature examples" };
export type Task = { cat: "understand" | "route" | "leave"; say: string; expect: string | null };

const U = (expect: string, ...say: string[]): Task[] => say.map((s) => ({ cat: "understand", say: s, expect }));
const R = (expect: string, ...say: string[]): Task[] => say.map((s) => ({ cat: "route", say: s, expect }));
const L = (...say: string[]): Task[] => say.map((s) => ({ cat: "leave", say: s, expect: null }));

/** The fixed tasks. Add new ones at the END of a group; never change or remove an old one. */
export const TASKS: readonly Task[] = [
  ...U("time", "what is the time right now", "got the time?", "tell me the current time"),
  ...U("date", "what's today's date", "which day of the week is it", "what is the date"),
  ...U("list_alarms", "what alarms do I have", "show my alarms", "are any alarms set"),
  ...U("phone_status", "how is my battery", "is my phone charging", "battery percentage", "how charged am I"),
  ...U("space_report", "is my phone storage full", "free space", "how much space is left on my phone"),
  ...U("list_recycle", "what's in the recycle bin", "show the bin"),
  ...U("find_duplicates", "find duplicate files", "are there duplicate photos"),
  ...U("tidy_downloads", "tidy my downloads", "clean up the downloads folder"),
  ...U("undo_tidy", "undo the tidy"),
  ...U("google_backup_now", "back up to google drive now", "backup now"),
  ...U("guardian_scan_apps", "scan my apps for problems", "is any app dangerous"),
  ...U("guardian_phone_health", "how healthy is my phone", "phone health check"),
  ...U("guardian_heavy_apps", "which apps use the most battery", "heavy apps"),
  ...U("guardian_storage_apps", "which apps take the most storage"),
  ...U("guardian_anomalies", "anything unusual on my phone"),
  ...U("guardian_data_usage", "which apps use the most data"),
  ...U("guardian_device_report", "give me a full device report"),
  ...U("browser_close", "close the browser"),
  ...U("flashlight", "turn the torch on", "flashlight off"),
  ...U("volume", "turn the volume down", "make it louder"),
  ...U("brightness", "make the screen brighter"),
  ...U("dnd", "do not disturb off", "silence notifications"),
  ...R("selftest", "run a self test"),
  ...R("daily-summary", "show me yesterday's summary"),
  ...R("starter-skills", "add the starter skills"),
  ...R("skills", "delete the skill morning check"),
  ...R("data", "how much data have I used this month"),
  ...R("web", "what's the weather in Lagos", "look up the capital of Kenya"),
  ...R("activity", "what did I do yesterday"),
  ...R("search", "search my notes for solar"),
  ...R("files", "open my files"),
  ...R("recipe", "morning brief", "tidy and back up"),
  ...R("scorecard", "how do you compare with Claude"),
  ...R("p2p", "share my skills with my other phone"),
  ...R("memory", "what do you know about me", "what do you remember about my sister"),
  ...R("job", "set a timer for 10 minutes and then tell me the time", "carry on with the job"),
  ...L("explain quantum physics", "write me a poem about rain", "what is the meaning of life", "summarise this article for me", "translate good morning into french", "who won the world cup in 2010"),
];

export type Run = { at: number; version: string; score: number; passed: number; total: number; cats: Partial<Record<Cat, [number, number]>>; misses: string[] };

function pass(t: Task): boolean {
  if (t.cat === "understand") return understand(t.say)?.id === t.expect;
  if (t.cat === "route") return routeOf(t.say) === t.expect;
  return understand(t.say) === null && routeOf(t.say) === null;
}

/** Marks every task. The score is the average of the category percentages, so no single group (like the 30 skills) dominates. */
export function runBench(version: string, at = Date.now()): Run {
  const cats: Partial<Record<Cat, [number, number]>> = {};
  const misses: string[] = [];
  const mark = (cat: Cat, ok: boolean, say: string) => { const c = cats[cat] ?? [0, 0]; c[1]++; if (ok) c[0]++; else misses.push(say); cats[cat] = c; };
  for (const t of TASKS) mark(t.cat, pass(t), t.say);
  const pack = starterSkills();
  for (const k of pack) for (const p of k.say) mark("skills", matchSkill(p, pack)?.id === k.id, p);
  for (const f of FEATURES) for (const s of f.try ?? []) mark("features", routeOf(s) !== null || understand(s) !== null, s);
  const list = Object.values(cats) as Array<[number, number]>;
  const passed = list.reduce((a, c) => a + c[0], 0);
  const total = list.reduce((a, c) => a + c[1], 0);
  const score = list.length ? Math.round((list.reduce((a, c) => a + (c[1] ? c[0] / c[1] : 1), 0) / list.length) * 1000) / 10 : 0;
  return { at, version, score, passed, total, cats, misses: misses.slice(0, 12) };
}

export const cleanHistory = (raw: unknown): Run[] =>
  (Array.isArray(raw) ? raw : []).filter((r): r is Run => !!r && typeof r.score === "number" && typeof r.at === "number" && typeof r.total === "number");

/** Compared with the run before: "up", "down" or "same", and by how much. */
export function change(prev: Run | undefined, now: Run): { dir: "up" | "down" | "same" | "first"; by: number } {
  if (!prev) return { dir: "first", by: 0 };
  const d = Math.round((now.score - prev.score) * 10) / 10;
  return { dir: d > 0 ? "up" : d < 0 ? "down" : "same", by: Math.abs(d) };
}

/** True when the score fell, so the self-test can flag it. */
export const slipped = (prev: Run | undefined, now: Run): boolean => !!prev && now.score < prev.score - 0.05;

/** Add a run. Every run is kept for good; only an exact repeat (same day, same version, same score) adds nothing new. */
export function addRun(history: Run[], run: Run): Run[] {
  const day = (r: Run) => new Date(r.at).toISOString().slice(0, 10);
  return history.some((r) => day(r) === day(run) && r.version === run.version && r.score === run.score && r.passed === run.passed) ? history : [...history, run];
}

export { isScoreCommand } from "./score-command";

const label = (r: Run) => new Date(r.at).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** The reply to "my score": today's score, the change, the weakest group, what it still gets wrong, and a short trend. */
export function scoreReply(history: Run[]): string {
  const h = cleanHistory(history);
  if (!h.length) return "I have no score yet. Say “test yourself” and I will take the first one.";
  const now = h[h.length - 1];
  const c = change(h[h.length - 2], now);
  const head = `My score is ${now.score} out of 100 (${now.passed} of ${now.total} test tasks right)` + (c.dir === "first" ? ". This is my first score." : c.dir === "same" ? ", the same as last time." : c.dir === "up" ? `, up ${c.by} since ${label(h[h.length - 2])}.` : `, down ${c.by} since ${label(h[h.length - 2])}.`);
  const lines = [head];
  const weak = (Object.entries(now.cats) as Array<[Cat, [number, number]]>).filter(([, v]) => v[0] < v[1]).sort((a, b) => a[1][0] / a[1][1] - b[1][0] / b[1][1]);
  if (weak.length) lines.push(`Weakest: ${weak.slice(0, 2).map(([k, v]) => `${CATS[k].toLowerCase()} (${v[0]} of ${v[1]})`).join(", ")}.`);
  if (now.misses.length) lines.push(`Still getting wrong: ${now.misses.slice(0, 4).map((m) => `“${m}”`).join(", ")}${now.misses.length > 4 ? " and more" : ""}.`);
  if (h.length > 1) lines.push(`Trend: ${h.slice(-6).map((r) => r.score).join(" → ")}.`);
  return lines.join("\n");
}

/** The understanding and routing tasks Diablo does not pass yet, with the answer each one should give. */
export function missedTasks(): Array<{ cat: Cat; say: string; expect: string | null }> {
  return TASKS.filter((t) => !pass(t)).map((t) => ({ cat: t.cat, say: t.say, expect: t.expect }));
}

/** What Diablo asks its builder to do to raise its own score (the check refuses any change that lowers it). */
export function improveRequest(): string | null {
  const miss = missedTasks().filter((m) => m.cat !== "leave");
  if (!miss.length) return null;
  return [
    "Raise Diablo's own test score by teaching it these sentences. For each one, make the existing code understand it the way the expected answer says, with the smallest change (usually adding a few phrasings to the matching entry, or widening the matching pattern a little).",
    ...miss.slice(0, 6).map((m) => (m.cat === "understand" ? `- "${m.say}" should be understood by shared/intent.ts as the request with id "${m.expect}".` : `- "${m.say}" should be sent by shared/routes.ts to the "${m.expect}" feature.`)),
    "Rules: do not change anything in tests/ or any file whose name starts with shared/score or lib/score. Do not remove or loosen any existing phrase or pattern. Every other sentence must keep working exactly as before. The score must go up, never down.",
  ].join("\n");
}
