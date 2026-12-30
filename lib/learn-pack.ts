/** Sharing what Diablo learned (phrasings, corrections, routines) between the user's own devices. Plain short words only. */
import { hasContent, learnedLine, makePack, mergePack, packKey, parsePack, type Pack } from "../shared/learn-pack";
import { logActivity } from "./activity";
import { announce } from "./announce";
import { loadGone, loadRoutines, saveGone, saveRoutines } from "./brain-routines";
import { loadSkills, storeSkills } from "./taught-skills";
import { loadLearned, saveLearned } from "./intent";
import { kv } from "./storage";
import { reportError } from "./report-error";

const SENT = "diablo.pack.sent.v1";

/** What this device holds right now. */
export async function buildPack(): Promise<Pack> {
  const l = await loadLearned();
  const skills = (await loadSkills()).filter((k) => k.allowed !== false);
  return makePack(l.phrases, l.blocked, await loadRoutines(), await loadGone(), Date.now(), skills);
}

/** True when the pack differs from the one last sent, so devices are not nagged with copies. */
export async function packChanged(p: Pack): Promise<boolean> {
  try { return (await kv.getItem(SENT)) !== packKey(p); } catch { return true; }
}
export async function markPackSent(p: Pack): Promise<void> { try { await kv.setItem(SENT, packKey(p)); } catch (e) { reportError("learn-pack", e); /* ignore */ } }

/** Merge a pack from another of our devices; tell the user in the chat what was learned. */
export async function applyPack(raw: unknown, from: string): Promise<void> {
  try {
    const incoming = parsePack(raw);
    if (!hasContent(incoming)) return;
    const l = await loadLearned();
    const mineSkills = await loadSkills();
    const mine = makePack(l.phrases, l.blocked, await loadRoutines(), await loadGone(), 0, mineSkills);
    const m = mergePack(mine, incoming);
    const line = learnedLine(m, from);
    if (!line) return;
    if (m.newPhrases || m.newBlocked) await saveLearned(m.pack.phrases, m.pack.blocked);
    if (m.newRoutines.length || m.removed.length) await saveRoutines(m.pack.routines, true);
    await saveGone(m.pack.gone);
    if (m.skills.added.length || m.skills.waiting.length || m.skills.removed.length) await storeSkills([...m.pack.skills, ...mineSkills.filter((k) => k.allowed === false && !m.pack.skills.some((x) => x.id === k.id) && !m.pack.gone.includes(k.id))]);
    await logActivity({ tool: "learn", cat: "device", who: from, summary: line });
    announce(line + " You can see and delete routines under Skills.");
  } catch { /* a bad pack is ignored */ }
}
