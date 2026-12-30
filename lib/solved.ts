/** Solved hard problems on the phone (kv `diablo.solved.v1`). Nothing is ever removed; wrong answers are only marked. */
import { addSolved, cleanSolved, feedback, reuse, reuseReply, type Learned, type Solved } from "../shared/solved";
import { logActivity } from "./activity";
import { kv } from "./storage";
import { reportError } from "./report-error";

const KEY = "diablo.solved.v1";

export async function loadSolved(): Promise<Solved[]> {
  try { const raw = await kv.getItem(KEY); return cleanSolved(raw ? JSON.parse(raw) : []); } catch { return []; }
}
const save = (l: Solved[]) => kv.setItem(KEY, JSON.stringify(l));

/** A trusted earlier answer, ready to show, or null. Counts the reuse. */
export async function findSolved(question: string): Promise<string | null> {
  try {
    const list = await loadSolved();
    const hit = reuse(list, question);
    if (!hit) return null;
    await save(list.map((s) => (s.id === hit.id ? { ...s, uses: (s.uses ?? 0) + 1, lastUsed: new Date().toISOString() } : s)));
    void logActivity({ tool: "think", cat: "ai", ok: true, summary: "Reused a checked answer from before (no AI)" });
    return reuseReply(hit);
  } catch { return null; }
}

/** Keeps a freshly checked answer. Returns its id (for "thanks" / "wrong"), or null when it was not kept. */
export async function rememberSolved(l: Learned): Promise<string | null> {
  try {
    const r = addSolved(await loadSolved(), l);
    if (r.id) { await save(r.list); void logActivity({ tool: "think", cat: "ai", ok: true, summary: `Kept a ${l.agreed ? "checked" : "worked"} answer to learn from` }); }
    return r.id;
  } catch { return null; }
}

export async function solvedFeedback(id: string, mark: "good" | "bad"): Promise<void> {
  try { await save(feedback(await loadSolved(), id, mark)); } catch (e) { reportError("solved", e); /* best effort */ }
}
