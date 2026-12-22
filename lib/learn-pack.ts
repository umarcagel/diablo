/** Sharing what Diablo learned (phrasings, corrections, routines) between the user's own devices. Plain short words only. */
import { hasContent, learnedLine, makePack, mergePack, packKey, parsePack, type Pack } from "../shared/learn-pack";
import { logActivity } from "./activity";
import { announce } from "./announce";
import { loadGone, loadRoutines, saveGone, saveRoutines } from "./brain-routines";
import { loadLearned, saveLearned } from "./intent";
import { kv } from "./storage";

const SENT = "diablo.pack.sent.v1";

/** What this device holds right now. */
export async function buildPack(): Promise<Pack> {
  const l = await loadLearned();
  return makePack(l.phrases, l.blocked, await loadRoutines(), await loadGone(), Date.now());
}

/** True when the pack differs from the one last sent, so devices are not nagged with copies. */
export async function packChanged(p: Pack): Promise<boolean> {
  try { return (await kv.getItem(SENT)) !== packKey(p); } catch { return true; }
}
export async function markPackSent(p: Pack): Promise<void> { try { await kv.setItem(SENT, packKey(p)); } catch { /* ignore */ } }

/** Merge a pack from another of our devices; tell the user in the chat what was learned. */
export async function applyPack(raw: unknown, from: string): Promise<void> {
  try {
    const incoming = parsePack(raw);
    if (!hasContent(incoming)) return;
    const l = await loadLearned();
    const mine = makePack(l.phrases, l.blocked, await loadRoutines(), await loadGone(), 0);
    const m = mergePack(mine, incoming);
    const line = learnedLine(m, from);
    if (!line) return;
    if (m.newPhrases || m.newBlocked) await saveLearned(m.pack.phrases, m.pack.blocked);
    if (m.newRoutines.length || m.removed.length) await saveRoutines(m.pack.routines, true);
    await saveGone(m.pack.gone);
    await logActivity({ tool: "learn", cat: "device", who: from, summary: line });
    announce(line + " You can see and delete routines under Skills.");
  } catch { /* a bad pack is ignored */ }
}
