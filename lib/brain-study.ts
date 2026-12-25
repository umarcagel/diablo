/** Diablo's study session (every 6 hours while the app is running or opened) and sharing what it knows with paired devices. */
import { AppState } from "react-native";
import { learn, shareable, type Fact } from "../shared/brain/knowledge";
import { dueForStudy, nextCursor, planStudy, studyPrompt, usableStudyAnswer, STUDY_BUDGET } from "../shared/brain/study";
import { ingestBackground, syncBackgroundPlan } from "./brain-bg";
import { runClaudeWatch } from "./claude-watch";
import { hasContent, type Pack } from "../shared/learn-pack";
import { buildPack, applyPack, markPackSent, packChanged } from "./learn-pack";
import { brainOn, loadFacts, loadStudy, markDirty, mergeIncoming, saveFacts, saveStudy, takeDirty } from "./brain";
import { chatWithFailover } from "./failover";
import { ask, getConfig, sendItem } from "./link";
import { runAutoBackup } from "./memory-box";
import { runIntentStudy } from "./intent";
import { receiveLessons, sendLessons } from "./lesson-share";
import { runWeeklyIdeas } from "./reports";
import { runPhraseStudy } from "./phrase-study";
import { checkActivitySize } from "./activity-guard";
import { announce } from "./announce";
import { weeklySelfTest } from "./selftest";
import { monthlyUseNote } from "./feature-use";
import { loadRuntimes } from "./providers-store";
import { loadSettings } from "./settings";
import { kv } from "./storage";

let running = false;

/** One study session. Safe to call any time; does nothing unless one is due (or `force`). */
export async function runStudy(force = false): Promise<{ ran: boolean; learned: number; verified: number }> {
  const none = { ran: false, learned: 0, verified: 0 };
  if (running || !(await brainOn())) return none;
  const state = await loadStudy();
  if (!force && !dueForStudy(state)) return none;
  running = true;
  try {
    const settings = await loadSettings(kv);
    const runtimes = await loadRuntimes(settings);
    if (!runtimes.length) return none;
    let facts = await loadFacts();
    const jobs = planStudy(facts, state, runtimes.map((r) => r.id), STUDY_BUDGET);
    let learned = 0;
    let verified = 0;
    let asked = 0;
    for (const job of jobs) {
      const pick = job.kind === "verify" ? runtimes.find((r) => !job.avoid.includes(r.id)) : runtimes[(state.runs + asked) % runtimes.length];
      if (!pick) continue;
      try {
        const { result } = await chatWithFailover(
          { messages: [{ role: "user", content: studyPrompt(job.q) }], context: { timezone: undefined, allowedTools: [] } },
          { providers: [pick], defaultId: pick.id, autoSwitch: false },
        );
        asked++;
        const text = result.type === "final" ? result.text : "";
        if (!usableStudyAnswer(text)) continue;
        const before = facts;
        facts = learn(facts, job.q, text, pick.id);
        if (facts !== before) job.kind === "verify" ? verified++ : learned++;
      } catch {
        break; // a limit or an outage: stop quietly, try again next session
      }
    }
    await saveFacts(facts);
    await saveStudy({ ...state, last: Date.now(), runs: state.runs + 1, learned: state.learned + learned, verified: state.verified + verified, asked: state.asked + asked, cursor: nextCursor(state, jobs) });
    void syncBrain();
    return { ran: true, learned, verified };
  } catch {
    return none;
  } finally {
    running = false;
  }
}

const batch = (facts: Fact[], pack?: Pack): string => {
  let list = facts;
  const make = () => JSON.stringify({ reply: true, facts: list, ...(pack ? { pack } : {}) });
  let text = make();
  while (text.length > 150_000 && list.length > 5) { list = list.slice(0, Math.floor(list.length / 2)); text = make(); }
  return text;
};

/** Tell every paired device (phones and PC) what Diablo has learned; each one answers with what it knows. */
export async function syncBrain(): Promise<number> {
  try {
    if (!(await brainOn())) return 0;
    const out = shareable(await loadFacts(), 0, 80);
    const pack = await buildPack();
    const sharePack = hasContent(pack) && (await packChanged(pack));
    if (!out.length && !sharePack) return 0;
    const text = batch(out, sharePack ? pack : undefined);
    const peers = getConfig().peers;
    // Live when the other device is reachable; otherwise the pack waits in the send list and is delivered even with the app closed.
    const sent = await Promise.all(peers.map(async (p) => {
      const live = await ask(p, { op: "item", kind: "brain", title: "brain", text }).then((r) => r.ok).catch(() => false);
      if (!live && sharePack) return (await sendItem(p, "brain", "brain", JSON.stringify({ reply: false, facts: [], pack })).catch(() => ({ ok: false }))).ok;
      return live;
    }));
    if (sharePack) await markPackSent(pack);
    return sent.filter(Boolean).length;
  } catch { return 0; }
}

/** What another device sent: merge it, and answer with our own knowledge when it asked for that. */
export async function receiveBrain(text: string, fromName: string): Promise<void> {
  try {
    if (!(await brainOn())) return;
    const msg = JSON.parse(text) as { reply?: boolean; facts?: unknown[]; pack?: unknown };
    if (!Array.isArray(msg.facts)) return;
    if (msg.facts.length) await mergeIncoming(msg.facts.slice(0, 200));
    if (msg.pack) await applyPack(msg.pack, fromName);
    if (msg.reply) {
      const peer = getConfig().peers.find((p) => p.name === fromName || p.owner === fromName || p.nick === fromName);
      const out = shareable(await loadFacts(), 0, 80);
      const pack = msg.pack ? await buildPack() : null;
      if (peer && (out.length || pack)) await ask(peer, { op: "item", kind: "brain", title: "brain", text: JSON.stringify({ reply: false, facts: out, ...(pack && hasContent(pack) ? { pack } : {}) }) }).catch(() => undefined);
    }
  } catch { /* a bad message from another device is ignored */ }
}

/** While Diablo is open: check every few minutes whether a study session is due, and share new knowledge. */
export function startBrain(): () => void {
  let busy = false;
  const tick = async () => {
    // Also while the app is in the background (the process is still alive); not when the system has stopped it.
    if (busy || (AppState.currentState !== "active" && AppState.currentState !== "background")) return;
    busy = true;
    try {
      await ingestBackground();
      await runStudy();
      await runPhraseStudy();
      await runAutoBackup();
      await runWeeklyIdeas();
      await runIntentStudy();
      await receiveLessons();
      await sendLessons();
      await syncBackgroundPlan();
      await checkActivitySize();
      await weeklySelfTest(announce);
      await monthlyUseNote(announce);
      await runClaudeWatch();
      const dirty = takeDirty();
      const pack = await buildPack();
      if (dirty || (hasContent(pack) && (await packChanged(pack)))) await syncBrain();
    } finally { busy = false; }
  };
  const first = setTimeout(() => void tick(), 20_000);
  const timer = setInterval(() => void tick(), 5 * 60_000);
  const sub = AppState.addEventListener("change", (s) => { if (s === "active") setTimeout(() => void tick(), 3_000); });
  markDirty();
  return () => { clearTimeout(first); clearInterval(timer); sub.remove(); };
}
