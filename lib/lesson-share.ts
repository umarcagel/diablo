/** Shares and receives lessons with every other Diablo through the public repo (see shared/lesson-share.ts). */
import Constants from "expo-constants";
import { merge, newInstallId, parseBlocked, parseLessons, shareable } from "../shared/lesson-share";
import { skillKey, mergeSkills, arrivalLine } from "../shared/taught-skills";
import { addExtras } from "../shared/intent";
import { MAX_REPORTS_PER_RUN, phraseKey, reportsV2, shareablePhrase, shareableSkill, takePhrases, takeSkills } from "../shared/wide-share";
import { announce } from "./announce";
import { loadGone } from "./brain-routines";
import { loadLearned, saveLearned } from "./intent";
import { logActivity } from "./activity";
import { loadSkills, saveSkills } from "./taught-skills";
import { brainOn } from "./brain";
import { loadShortcuts } from "./learned";
import { kv } from "./storage";
import { fetchWithTimeout } from "./fetch-timeout";

const REPO = "umarcagel/diablo";
const BASE = `https://raw.githubusercontent.com/${REPO}/main/shared-lessons/`;
const KEY = "diablo.share.v1";
const SHORTCUTS = "diablo.shortcuts.v1";
const DAY = 30 * 60_000; // how often to look for new lessons from other Diablos (was once a day)

export type ShareState = { receive: boolean; send: boolean; id: string; lastSync: number; got: number; sentCount: number; sent: string[]; sentPhrases: string[]; sentSkills: string[] };
const fresh = (): ShareState => ({ receive: true, send: true, id: newInstallId(), lastSync: 0, got: 0, sentCount: 0, sent: [], sentPhrases: [], sentSkills: [] });

export async function loadShare(): Promise<ShareState> {
  try {
    const raw = await kv.getItem(KEY);
    const s = raw ? { ...fresh(), ...(JSON.parse(raw) as Partial<ShareState>) } : fresh();
    if (!raw) await kv.setItem(KEY, JSON.stringify(s));
    return s;
  } catch { return fresh(); }
}
const saveShare = (s: ShareState) => kv.setItem(KEY, JSON.stringify(s)).catch(() => undefined);

export async function setShare(part: Partial<Pick<ShareState, "receive" | "send">>): Promise<ShareState> {
  const s = { ...(await loadShare()), ...part };
  await saveShare(s);
  return s;
}

const shareKey = (): string => String(((Constants.expoConfig?.extra ?? {}) as Record<string, unknown>).shareKey ?? "");
export const canSendOut = (): boolean => shareKey().length > 10;

async function getJson(name: string): Promise<unknown> {
  const r = await fetchWithTimeout(BASE + name, { headers: { "Cache-Control": "no-cache" } });
  if (!r.ok) throw new Error(String(r.status));
  const text = await r.text();
  if (text.length > 50_000_000) throw new Error("too big");
  return JSON.parse(text);
}


/** Learned phrasings and skills from every other Diablo. Each one is checked again here before it is used. */
async function receiveWide(blocked: string[]): Promise<{ phrases: number; skills: number; sentPhrases: string[]; sentSkills: string[] }> {
  const st = await loadShare();
  const out = { phrases: 0, skills: 0, sentPhrases: st.sentPhrases, sentSkills: st.sentSkills };
  try {
    const [phr, skl] = await Promise.all([getJson("phrases.json").catch(() => null), getJson("skills.json").catch(() => null)]);
    const cur = await loadLearned();
    const newP = takePhrases((phr as { phrases?: unknown } | null)?.phrases, cur.phrases, blocked);
    if (newP.length) {
      await saveLearned(addExtras(cur.phrases, newP), cur.blocked);
      out.phrases = newP.length;
      out.sentPhrases = [...out.sentPhrases, ...newP.map(phraseKey)]; // already known to everyone: not sent back
    }
    const mine = await loadSkills();
    const gone = await loadGone();
    const newS = takeSkills((skl as { skills?: unknown } | null)?.skills, mine, gone, blocked);
    if (newS.length) {
      const m = mergeSkills(mine, newS, gone);
      await saveSkills(m.list);
      out.skills = m.added.length;
      out.sentSkills = [...out.sentSkills, ...newS.map((k) => k.id)];
      const line = arrivalLine(m, "other Diablos");
      if (line) announce(line);
    }
    if (out.phrases || out.skills) void logActivity({ tool: "share", cat: "sync", summary: `Learned from other Diablos: ${out.phrases} phrasings, ${out.skills} skills`, ok: true });
  } catch { /* try again next time */ }
  return out;
}

/** Every half hour: take in what other Diablos have learned, re-testing each lesson here first. */
export async function receiveLessons(force = false): Promise<number> {
  try {
    const s = await loadShare();
    if (!s.receive || !(await brainOn())) return 0;
    if (!force && Date.now() - s.lastSync < DAY) return 0;
    const [lessons, blocked] = await Promise.all([getJson("lessons.json"), getJson("blocked.json").catch(() => [])]);
    const list = await loadShortcuts();
    const r = merge(list, parseLessons(lessons).lessons, parseBlocked(blocked));
    if (r.added || r.removed) await kv.setItem(SHORTCUTS, JSON.stringify(r.list));
    const wide = await receiveWide(parseBlocked(blocked));
    await saveShare({ ...(await loadShare()), lastSync: Date.now(), got: r.list.filter((x) => x.shared).length, sentPhrases: wide.sentPhrases, sentSkills: wide.sentSkills });
    return r.added + wide.phrases + wide.skills;
  } catch { return 0; }
}

/** Reports this phone's own safe lessons (once each) so that every other Diablo can learn them right away. */
export async function sendLessons(): Promise<number> {
  try {
    const s = await loadShare();
    if (!s.send || !canSendOut() || !(await brainOn())) return 0;
    const lessons = (await loadShortcuts()).map(shareable).filter((t): t is string => !!t && !s.sent.includes(t));
    const phrases = (await loadLearned()).phrases.filter((x) => shareablePhrase(x) && !s.sentPhrases.includes(phraseKey(x)));
    const skills = (await loadSkills()).filter((k) => k.from !== "starter pack" && k.from !== "habit" && shareableSkill(k) && !s.sentSkills.includes(k.id));
    const chunks = reportsV2(s.id, { lessons, phrases, skills }).slice(0, MAX_REPORTS_PER_RUN);
    if (!chunks.length) return 0;
    let sent = 0; const sentL: string[] = []; const sentP: string[] = []; const sentS: string[] = [];
    for (const c of chunks) {
      const r = await fetchWithTimeout(`https://api.github.com/repos/${REPO}/issues`, {
        method: "POST",
        headers: { Authorization: `Bearer ${shareKey()}`, Accept: "application/vnd.github+json", "Content-Type": "application/json", "X-GitHub-Api-Version": "2022-11-28" },
        body: JSON.stringify(c),
      });
      if (!r.ok) break;
      const j = JSON.parse(c.body) as { lessons: string[]; phrases: Array<{ id: string; say: string }>; skills: Array<{ name: string }> };
      sentL.push(...j.lessons); sentP.push(...j.phrases.map(phraseKey)); sentS.push(...j.skills.map((k) => skillKey(k.name)));
      sent += j.lessons.length + j.phrases.length + j.skills.length;
    }
    if (!sent) return 0;
    await saveShare({ ...(await loadShare()), sent: [...s.sent, ...sentL], sentPhrases: [...s.sentPhrases, ...sentP], sentSkills: [...s.sentSkills, ...sentS], sentCount: s.sentCount + sent });
    void logActivity({ tool: "share", cat: "sync", summary: `Shared with other Diablos: ${sentL.length} lessons, ${sentP.length} phrasings, ${sentS.length} skills`, ok: true });
    return sent;
  } catch { return 0; }
}
