/** Shares and receives lessons with every other Diablo through the public repo (see shared/lesson-share.ts). */
import Constants from "expo-constants";
import { merge, newInstallId, parseBlocked, parseLessons, report, shareable, SEND_PER_RUN } from "../shared/lesson-share";
import { brainOn } from "./brain";
import { loadShortcuts } from "./learned";
import { kv } from "./storage";

const REPO = "umarcagel/diablo";
const BASE = `https://raw.githubusercontent.com/${REPO}/main/shared-lessons/`;
const KEY = "diablo.share.v1";
const SHORTCUTS = "diablo.shortcuts.v1";
const DAY = 30 * 60_000; // how often to look for new lessons from other Diablos (was once a day)

export type ShareState = { receive: boolean; send: boolean; id: string; lastSync: number; got: number; sentCount: number; sent: string[] };
const fresh = (): ShareState => ({ receive: true, send: true, id: newInstallId(), lastSync: 0, got: 0, sentCount: 0, sent: [] });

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
  const r = await fetch(BASE + name, { headers: { "Cache-Control": "no-cache" } });
  if (!r.ok) throw new Error(String(r.status));
  const text = await r.text();
  if (text.length > 50_000_000) throw new Error("too big");
  return JSON.parse(text);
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
    await saveShare({ ...(await loadShare()), lastSync: Date.now(), got: r.list.filter((x) => x.shared).length });
    return r.added;
  } catch { return 0; }
}

/** Reports this phone's own safe lessons (once each) so that every other Diablo can learn them right away. */
export async function sendLessons(): Promise<number> {
  try {
    const s = await loadShare();
    if (!s.send || !canSendOut() || !(await brainOn())) return 0;
    const todo = (await loadShortcuts()).map(shareable).filter((t): t is string => !!t && !s.sent.includes(t)).slice(0, SEND_PER_RUN);
    if (!todo.length) return 0;
    const rep = report(s.id, todo);
    const r = await fetch(`https://api.github.com/repos/${REPO}/issues`, {
      method: "POST",
      headers: { Authorization: `Bearer ${shareKey()}`, Accept: "application/vnd.github+json", "Content-Type": "application/json", "X-GitHub-Api-Version": "2022-11-28" },
      body: JSON.stringify(rep),
    });
    if (!r.ok) return 0;
    await saveShare({ ...(await loadShare()), sent: [...s.sent, ...todo], sentCount: s.sentCount + todo.length });
    return todo.length;
  } catch { return 0; }
}
