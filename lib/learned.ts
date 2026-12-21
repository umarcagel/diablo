/** Persistence and execution of learned shortcuts (see shared/learned.ts). */
import { recordActivity } from "./activity";
import { candidateFrom, matchShortcut, observe, type Shortcut } from "../shared/learned";
import { executeDeviceTool, type DeviceToolContext } from "./device-tools";
import { runOffline } from "./offline-agent";
import { kv } from "./storage";

const KEY = "diablo.shortcuts.v1";
const ON_KEY = "diablo.shortcuts.on.v1";

export async function loadShortcuts(): Promise<Shortcut[]> {
  try {
    const raw = await kv.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as Shortcut[]) : [];
  } catch {
    return [];
  }
}

async function save(list: Shortcut[]): Promise<void> {
  try {
    await kv.setItem(KEY, JSON.stringify(list));
  } catch {
    /* best effort */
  }
}

export async function learningOn(): Promise<boolean> {
  try {
    return (await kv.getItem(ON_KEY)) !== "off";
  } catch {
    return true;
  }
}

export async function setLearningOn(on: boolean): Promise<void> {
  try {
    await kv.setItem(ON_KEY, on ? "on" : "off");
  } catch {
    /* ignore */
  }
}

export async function deleteShortcut(id: string): Promise<void> {
  await save((await loadShortcuts()).filter((s) => s.id !== id));
}

export async function clearShortcuts(): Promise<void> {
  await save([]);
}

/** After an AI turn: remember the phrasing if it was a simple, safe, repeatable request. */
export async function recordLearning(text: string, executed: Array<{ name: string; arguments: string; ok: boolean }>): Promise<void> {
  try {
    if (!(await learningOn())) return;
    const c = candidateFrom(text, executed);
    if (!c) return;
    await save(observe(await loadShortcuts(), c));
  } catch {
    /* learning must never break a turn */
  }
}

/** Before an AI call: answer a learned phrase on the phone. Returns the reply, or null. */
export async function tryShortcut(text: string, ctx: DeviceToolContext): Promise<string | null> {
  try {
    if (!(await learningOn())) return null;
    const list = await loadShortcuts();
    const hit = matchShortcut(list, text);
    if (!hit) return null;
    let reply: string | null = null;
    if (hit.shortcut.tool === "list_alarms") {
      reply = await runOffline({ kind: "list_alarms" }, { kv: ctx.kv, confirm: ctx.confirm });
    } else {
      const out = await executeDeviceTool({ id: "shortcut", name: hit.shortcut.tool, arguments: JSON.stringify(hit.args) }, ctx);
      reply = out.trace.ok ? `Done. ${out.trace.summary}.` : null;
      void recordActivity(ctx.kv, [out.trace]);
    }
    if (reply) await save(list.map((s) => (s.id === hit.shortcut.id ? { ...s, uses: s.uses + 1 } : s)));
    return reply;
  } catch {
    return null;
  }
}

/** Phrasings checked by practice (two providers agree): learned straight away, no need to see them twice. */
export async function learnVerified(items: Array<{ say: string; time: string }>): Promise<number> {
  try {
    if (!(await learningOn())) return 0;
    let list = await loadShortcuts(); let n = 0;
    for (const it of items) {
      const c = candidateFrom(it.say, [{ name: "set_alarm", arguments: JSON.stringify({ time: it.time }), ok: true }]);
      if (!c) continue;
      list = observe(observe(list, c), c); n++;
    }
    if (n) await save(list);
    return n;
  } catch {
    return 0;
  }
}
