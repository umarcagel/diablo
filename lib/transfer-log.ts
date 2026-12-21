/** Writes every file and item that moves between devices into the activity log. */
import { diffQueue, withSize, type QSeen } from "../shared/activity-log";
import { logActivity } from "./activity";
import { kv } from "./storage";

const SEEN = "diablo.act2.queue";
const cancelled: string[] = [];

export const logSent = (who: string, name: string, size: number, ok: boolean, error?: string): Promise<void> =>
  logActivity({ tool: "send", cat: "file", ok, who, size, summary: ok ? `Put ${withSize(name, size)} on the send list for ${who}` : `Could not send ${name} to ${who}${error ? `: ${error}` : ""}` });
export const logGot = (who: string, name: string, size: number, ok: boolean, error?: string): Promise<void> =>
  logActivity({ tool: "receive", cat: "file", ok, who, size, summary: ok ? `Got ${withSize(name, size)} from ${who}` : `Could not get ${name} from ${who}${error ? `: ${error}` : ""}` });
export const logItem = (dir: "to" | "from", kind: string, title: string, who: string, ok = true, error?: string): Promise<void> =>
  logActivity({ tool: dir === "to" ? "send" : "receive", cat: kind === "file" ? "file" : kind === "task" ? "task" : kind === "note" ? "note" : "device", ok, who,
    summary: ok ? `${dir === "to" ? "Sent" : "Received"} a ${kind}${title ? ` “${title.slice(0, 60)}”` : ""} ${dir === "to" ? "to" : "from"} ${who}` : `Could not ${dir === "to" ? "send" : "get"} a ${kind} ${dir === "to" ? "to" : "from"} ${who}${error ? `: ${error}` : ""}` });
export const noteCancelled = (id: string): void => { cancelled.push(id); if (cancelled.length > 50) cancelled.shift(); };

/** Looks at the send list and logs what was delivered or failed since last time. */
export async function syncQueueLog(queue: Array<{ id: string; pid: string; title: string; size: number; state: string; tries: number; kind?: string }>, nameOf: (pid: string) => string): Promise<void> {
  try {
    let prev: QSeen = {};
    try { prev = JSON.parse((await kv.getItem(SEEN)) ?? "{}") as QSeen; } catch { prev = {}; }
    const { events, next } = diffQueue(prev, queue, cancelled.splice(0));
    await kv.setItem(SEEN, JSON.stringify(next));
    for (const e of events) {
      const who = nameOf(e.pid);
      await logActivity({ tool: "send", cat: "file", who, size: e.size, ok: e.kind !== "failed",
        summary: e.kind === "sent" ? `Delivered ${withSize(e.title, e.size)} to ${who}` : e.kind === "failed" ? `Could not deliver ${e.title} to ${who} yet (it will keep trying)` : `Removed ${e.title} from the send list` });
    }
  } catch { /* ignore */ }
}

type InItem = { kind?: string; title?: string; text?: string; from?: string; auto?: boolean; name?: string; size?: number; cmd?: string; private?: boolean };
/** What arrived from other phones or the PC (files, notes, tasks, copied text, and things the PC asked this phone to do). */
export async function logInbox(items: InItem[]): Promise<void> {
  for (const i of items) {
    const kind = String(i.kind ?? "");
    const who = String(i.from ?? "") || (i.auto ? "your PC" : "another device");
    const title = String(i.title ?? "");
    if (!kind || kind === "keyrequest" || kind === "keyproblem" || kind === "reconnect" || kind === "brain") continue;
    if (kind === "paired") await logActivity({ tool: "pair", cat: "device", who: title, summary: `Paired with ${title || "a device"}` });
    else if (kind === "file") await logGot(who, title || String(i.name ?? "a file"), Number(i.size) || 0, true);
    else if (kind === "ring") await logActivity({ tool: "receive", cat: "device", who, summary: `${who} rang this phone` });
    else if (kind === "clip") await logActivity({ tool: "receive", cat: "device", who, summary: `Got copied text from ${who}` });
    else if (kind === "command") await logActivity({ tool: "pc-command", cat: "device", who, summary: `${who} asked this phone to: ${String(i.cmd ?? "").slice(0, 60) || "do something"}` });
    else if (kind === "noteedit") await logActivity({ tool: "receive", cat: "note", who, summary: `Note edited from ${who}` });
    else if (kind === "taskdone") await logActivity({ tool: "receive", cat: "task", who, summary: `Task marked done from ${who}` });
    else if (kind === "alarm" || kind === "alarmdel") await logActivity({ tool: "receive", cat: "alarm", who, summary: kind === "alarm" ? `Alarm set from ${who}` : `Alarm removed from ${who}` });
    else if (kind === "quiet") await logActivity({ tool: "receive", cat: "device", who, summary: `Quiet time ${String(i.text) === "on" ? "switched on" : "switched off"} from ${who}` });
    else await logItem("from", kind, title, who);
  }
}
export const peerName = (pid: string, peers: Array<{ pid: string; name: string; nick?: string }>): string => { const p = peers.find((x) => x.pid === pid); return p?.nick || p?.name || "a device"; };
