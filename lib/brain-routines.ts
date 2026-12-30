/** Routines on this phone (see shared/brain/routines.ts): offered when a sequence repeats, started with one phrase. Never shared. */
import type { HabitEvent } from "../shared/brain/habits";
import { isYes } from "../shared/brain/habits";
import { routineKey, nextOffer, offerText, parseCommand, parseList, save, type Candidate, type Routine } from "../shared/brain/routines";
import { brainOn } from "./brain";
import { noteUsed } from "./screen-use";
import { kv } from "./storage";
import { reportError } from "./report-error";

const ROUTINES = "diablo.routines.v1";
const OFFERED = "diablo.routines.offered.v1";
const EVENTS = "diablo.habits.events.v1";
let pending: { c: Candidate; at: number } | null = null;

export const loadRoutines = async (): Promise<Routine[]> => { try { return parseList(await kv.getItem(ROUTINES)); } catch { return []; } };
const GONE = "diablo.routines.gone.v1";
export const loadGone = async (): Promise<string[]> => { try { const v = JSON.parse((await kv.getItem(GONE)) ?? "[]") as unknown; return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; } };
export const saveGone = async (g: string[]): Promise<void> => { try { await kv.setItem(GONE, JSON.stringify(g.slice(-60))); } catch (e) { reportError("brain-routines", e); /* best effort */ } };
/** Saves the list; a routine that disappeared from it is remembered as removed so other devices stop re-sharing it. */
export const saveRoutines = async (l: Routine[], keepGone = false): Promise<void> => {
  try {
    if (!keepGone) {
      const before = await loadRoutines();
      const left = new Set(l.map((r) => routineKey(r.name)));
      const dropped = before.map((r) => routineKey(r.name)).filter((k) => !left.has(k));
      const gone = [...new Set([...(await loadGone()), ...dropped])].filter((k) => !left.has(k)).slice(-60);
      await kv.setItem(GONE, JSON.stringify(gone));
    }
    await kv.setItem(ROUTINES, JSON.stringify(l));
  } catch { /* best effort */ }
};

/** A line offering to save a repeated sequence as a routine, or null. At most once a day per sequence. */
export async function routineOffer(): Promise<string | null> {
  try {
    if (!(await brainOn())) return null;
    const events: HabitEvent[] = JSON.parse((await kv.getItem(EVENTS)) ?? "[]");
    const offered: Record<string, number> = JSON.parse((await kv.getItem(OFFERED)) ?? "{}");
    const c = nextOffer(events, await loadRoutines(), offered, Date.now());
    if (!c) return null;
    offered[c.key] = Math.floor(Date.now() / 86_400_000);
    await kv.setItem(OFFERED, JSON.stringify(offered));
    pending = { c, at: Date.now() };
    return offerText(c);
  } catch { return null; }
}

export type RoutineResult = { reply: string; run?: string[] };

/** Handles "yes" to an offer, "run my morning routine", "what routines do I have", "delete my … routine". Null when the words are about something else. */
export async function routineCommand(text: string): Promise<RoutineResult | null> {
  try {
    if (!(await brainOn())) return null;
    if (pending && Date.now() - pending.at < 15 * 60_000 && isYes(text)) {
      const done = save(await loadRoutines(), pending.c, Date.now());
      pending = null;
      await saveRoutines(done.list);
      return { reply: `Saved as “${done.routine.name}”. Say “run my ${done.routine.name}” any time and I'll do all ${done.routine.steps.length} steps.` };
    }
    const list = await loadRoutines();
    if (!list.length && !/routine/i.test(text)) return null;
    const cmd = parseCommand(list, text);
    if (!cmd) return null;
    if (cmd.kind === "list") return { reply: list.length ? "Your routines:\n" + list.map((r) => `• ${r.name}: ${r.steps.join(" → ")}${r.off ? " (paused)" : ""}`).join("\n") : "You have no routines yet. When you repeat the same few things in a row on several days, I'll offer to save them." };
    if (cmd.kind === "unknown") return list.length ? { reply: `I don't have a routine called “${cmd.name}”. You have: ${list.map((r) => r.name).join(", ")}.` } : null;
    if (cmd.kind === "pause" || cmd.kind === "resume") {
      const off = cmd.kind === "pause";
      await saveRoutines(list.map((r) => (r.name === cmd.routine.name ? { ...r, off } : r)));
      return { reply: off ? `Paused “${cmd.routine.name}”. I won't suggest it or run it until you say “turn on my ${cmd.routine.name}”.` : `“${cmd.routine.name}” is on again.` };
    }
    if (cmd.kind === "run" && cmd.routine.off) return { reply: `“${cmd.routine.name}” is paused. Say “turn on my ${cmd.routine.name}” first.` };
    if (cmd.kind === "run") void noteUsed(routineKey(cmd.routine.name));
    if (cmd.kind === "delete") { await saveRoutines(list.filter((r) => r !== cmd.routine && r.name !== cmd.routine.name)); return { reply: `Removed “${cmd.routine.name}”.` }; }
    return { reply: `Running your ${cmd.routine.name}: ${cmd.routine.steps.map((s, i) => `${i + 1}) ${s}`).join(", ")}.`, run: cmd.routine.steps };
  } catch { return null; }
}
