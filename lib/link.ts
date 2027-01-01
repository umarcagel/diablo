/** Private sharing between the user's own phones (modules/diablo-link). Everything is end-to-end sealed and stays on the local network. */
import { Linking, Platform } from "react-native";

import { browse as browseLocal } from "./files-api";
import { absolutePath } from "./storage-api";
import type { SharedFile } from "../shared/share";

import { kv } from "./storage";
import { logGot, logInbox, logItem, logSent, noteCancelled, peerName, syncQueueLog } from "./transfer-log";
import { NO_NAMES, displayName, parseNames, withNick, withOwner, type Names } from "../shared/device-names";
import { applyPoll, type PeerLive } from "../shared/peer-live";
import { buildSnapshot, planNoteEdit, shareOn, SHARE_KEY, CMDS_KEY, cmdsOn, keyPackage, destFolder, isFullPath, toFullPath, parseSelfCheck, type SelfStep, folderUri, parseQueue, transferId, updateVersionOf, type QueueEntry, mergeReceived, parseConfig, parseNearby, parseReceived, RECEIVED_KEY, type LinkConfig, type Nearby, type Peer, type Received } from "../shared/link";
import { reportError } from "./report-error";

type Native = {
  config(): string;
  takeTileRequest(): boolean;
  setOffers(on: boolean): void;
  setAutoSend?(mode: string): void;
  getAutoSend?(): string;
  setAutoTargets?(csv: string): void;
  getAutoTargets?(): string;
  checkPeer(pid: string): Promise<string>;
  pullNow(pid: string): Promise<string>;
  refreshPeer(pid: string): Promise<string>;
  reconnectStart(pid: string): Promise<string>;
  reconnectWait(pid: string): Promise<string>;
  reconnectApprove(pid: string, yes: boolean): boolean;
  testFile(pid: string): Promise<string>;
  selfCheck(pid: string): Promise<string>;
  networkInfo(): string;
  batteryOk(): boolean;
  manufacturer(): string;
  openBatterySettings(): boolean;
  logTail(n: number): string;
  logClear(): void;
  packZip(json: string, name: string): Promise<string>;
  setName(n: string): void;
  setRoots(json: string): void;
  removePeer(pid: string): void;
  setPeerName(pid: string, name: string): void;
  localIp(): string;
  randomCode(): string;
  start(): void;
  stop(): void;
  status(): string;
  pairingStart(code: string): void;
  pairingStop(): void;
  discover(): Promise<string>;
  pairJoin(host: string, port: number, code: string, name: string): Promise<string>;
  call(pid: string, host: string, port: number, header: string, bodyUri: string, saveTo: string): Promise<string>;
  find(pid: string): Promise<string>;
  progress(): string;
  takeInbox(): string;
  stopRing(): void;
  pcPairStart(): string;
  pcPairStop(): void;
  removePc(id: string): void;
  outboxAdd(kind: string, title: string, text: string, uri: string, size: number): void;
  setSnapshot(json: string): void;
  ensure(): boolean;
  pcApprove(token: string): string;
  setSort(on: boolean): void;
  clipboardText(): string;
  queueFile(pid: string, uri: string, name: string, size: number, rel: string, mt: number, tid: string): Promise<string>;
  queueItem(pid: string, kind: string, title: string, text: string): string;
  queueList(): string;
  queueRemove(id: string): void;
  queueRetry(id: string): void;
};

export function nativeLink(): Native | null {
  try {
    return (globalThis as unknown as { expo?: { modules?: { DiabloLink?: Native } } }).expo?.modules?.DiabloLink ?? null;
  } catch {
    return null;
  }
}
export const hasLink = (): boolean => Platform.OS === "android" && !!nativeLink();

// Device names: my own nickname first, then the owner's name, then the name from pairing (see shared/device-names.ts).
const NAMES_KEY = "diablo.deviceNames";
let names: Names = NO_NAMES;
void kv.getItem(NAMES_KEY).then((raw) => { names = parseNames(raw); }).catch(() => undefined);
export const setNickname = async (pid: string, nick: string): Promise<void> => {
  names = withNick(names, pid, nick);
  try { await kv.setItem(NAMES_KEY, JSON.stringify(names)); } catch (e) { reportError("link", e); /* the name still works until the app closes */ }
};
const learnOwner = (pid: string, name: unknown): void => {
  const next = withOwner(names, pid, String(name ?? ""));
  if (next === names) return;
  names = next;
  void kv.setItem(NAMES_KEY, JSON.stringify(names)).catch(() => undefined);
};
const named = (p: Peer): Peer => ({ ...p, nick: names.nick[p.pid], owner: names.owner[p.pid] ?? p.name, name: displayName(names, p.pid, p.name) });

export const getConfig = (): LinkConfig => {
  const n = nativeLink();
  if (!n) return { name: "My phone", on: false, roots: [], peers: [], pcs: [], sort: true };
  const c = parseConfig(n.config());
  return { ...c, peers: c.peers.map(named) };
};

export type Reply = { ok: boolean; error?: string; [k: string]: unknown };
const asReply = (raw: string): Reply => {
  try {
    return JSON.parse(raw) as Reply;
  } catch {
    return { ok: false, error: "Unexpected answer from the other phone." };
  }
};

export function receiving(): { on: boolean; running: boolean; ringing: boolean; pairing: boolean; port: number } {
  const n = nativeLink();
  try {
    const s = JSON.parse(n?.status() ?? "{}");
    return { on: getConfig().on, running: !!s.running, ringing: !!s.ringing, pairing: !!s.pairing, port: Number(s.port) || 0 };
  } catch {
    return { on: false, running: false, ringing: false, pairing: false, port: 0 };
  }
}
export const setReceiving = (on: boolean): void => {
  const n = nativeLink();
  if (!n) return;
  if (on) n.start();
  else n.stop();
};

export function startPairing(): string {
  const n = nativeLink();
  if (!n) return "";
  const code = n.randomCode();
  n.pairingStart(code);
  return code;
}
export const stopPairing = (): void => nativeLink()?.pairingStop();

export async function findNearby(): Promise<Nearby[]> {
  const n = nativeLink();
  return n ? parseNearby(await n.discover()) : [];
}
export async function joinPhone(near: Nearby, code: string, myName: string): Promise<Reply> {
  const n = nativeLink();
  if (!n) return { ok: false, error: "This version cannot share between phones." };
  return asReply(await n.pairJoin(near.host, near.port, code, myName));
}

/** One request to a paired phone. If it cannot be reached at its last address, it is searched for once and the request retried. */
export async function ask(peer: Peer, header: Record<string, unknown>, bodyUri = "", saveTo = ""): Promise<Reply> {
  const n = nativeLink();
  if (!n) return { ok: false, error: "This version cannot share between phones." };
  const go = async (host: string, port: number) => asReply(await n.call(peer.pid, host, port, JSON.stringify(header), bodyUri, saveTo));
  let r: Reply = peer.host ? await go(peer.host, peer.port || 8765) : { ok: false, unreachable: true };
  if (!r.ok && r.unreachable) {
    const found = await n.find(peer.pid);
    if (found) {
      const f = JSON.parse(found) as { host: string; port: number };
      r = await go(f.host, f.port);
    } else if (!peer.host) {
      r = { ok: false, error: "Could not find that phone. Check that it is on the same Wi-Fi (or your hotspot) and that Diablo is installed there.", unreachable: true };
    }
  }
  return r;
}

export type SendFile = { uri: string; name: string; size: number; rel?: string; mt?: number };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/**
 * Puts a file on the send list. It is sent in the background by the phone, as soon as the other phone can be reached, even days later,
 * and carries on from where it stopped if the connection drops (when the file's change time is known).
 */
export async function sendFile(peer: Peer, f: SendFile): Promise<Reply> {
  const n = nativeLink();
  if (!n) return { ok: false, error: "This version cannot share between phones." };
  // A second safety net: whatever the caller did, a short location is turned into the full one here, and a file that cannot be found is refused at once.
  f = { ...f, uri: toFullPath(f.uri, absolutePath) };
  if (!isFullPath(f.uri)) return { ok: false, error: `Diablo could not find ${f.name}. Pick the file again.` };
  const tid = transferId(peer.pid, f.rel ?? "", f.name, f.size, f.mt ?? 0);
  const queued = asReply(await n.queueFile(peer.pid, f.uri, f.name, f.size, f.rel ?? "", f.mt ?? 0, tid));
  void logSent(peerLabel(peer), f.name, f.size, queued.ok, queued.error);
  return queued;
}
/** Fetches one shared file, trying again (and carrying on from the part already saved) if the connection drops. */
export async function getFile(peer: Peer, path: string, saveTo: string): Promise<Reply> {
  let last: Reply = { ok: false, error: "Could not get the file." };
  for (let attempt = 0; attempt < 4; attempt++) {
    last = await ask(peer, { op: "get", path }, "", saveTo);
    if (last.ok || !last.unreachable) break;
    await pause(1500);
  }
  void logGot(peerLabel(peer), path.split("/").pop() || path, Number(last.size) || 0, last.ok, last.error);
  return last;
}
/** Puts a note, task, link or text on the send list. */
export const sendItem = async (peer: Peer, kind: "note" | "task" | "link" | "text" | "brain", title: string, text: string): Promise<Reply> => {
  const n = nativeLink();
  if (!n) return { ok: false, error: "This version cannot share between phones." };
  const r = asReply(n.queueItem(peer.pid, kind, title, text));
  if (kind !== "brain") void logItem("to", kind, title, peerLabel(peer), r.ok, r.error);
  return r;
};

export const listQueue = (): QueueEntry[] => parseQueue(nativeLink()?.queueList() ?? "[]");
export const removeQueued = (id: string): void => { noteCancelled(id); nativeLink()?.queueRemove(id); };
export const retryQueued = (id = ""): void => nativeLink()?.queueRetry(id);
const peerLabel = (p: Peer): string => p.nick || p.name || "a phone";
export const ringPhone = (peer: Peer): Promise<Reply> => ask(peer, { op: "ring" });
export const hello = async (peer: Peer): Promise<Reply> => { const r = await ask(peer, { op: "hello" }); if (r.ok) learnOwner(peer.pid, r.name); return r; };

export type Entry = { n: string; d: boolean; s: number; p: string };
export async function browse(peer: Peer, path: string): Promise<{ ok: boolean; error?: string; path: string; entries: Entry[] }> {
  // Big folders come in pages (one reply must stay small); "next" is where the next page starts, -1 at the end.
  const all: Entry[] = [];
  let off = 0;
  let shown = path;
  for (let page = 0; page < 200; page++) {
    const r = await ask(peer, off ? { op: "list", path, off } : { op: "list", path });
    if (!r.ok) return all.length ? { ok: true, path: shown, entries: all } : { ok: false, error: r.error, path, entries: [] };
    shown = String(r.path ?? path);
    if (Array.isArray(r.entries)) all.push(...(r.entries as Entry[]));
    const next = Number(r.next ?? -1);
    if (!(next > off)) break;
    off = next;
  }
  return { ok: true, path: shown, entries: all };
}
export const DOWNLOAD_DIR = "/storage/emulated/0/Download/Diablo Link";
const cleanName = (n: string): string => n.replace(/[\\/:*?"<>|]/g, "_");

/** Copies a whole shared folder (and the folders inside it) from a paired phone into Downloads › Diablo Link. */
export async function fetchFolder(peer: Peer, e: Entry, onFile?: (name: string, count: number) => void): Promise<{ ok: boolean; files: number; error?: string }> {
  let files = 0;
  const walk = async (path: string, rel: string, depth: number): Promise<string | null> => {
    if (depth > 8) return null;
    const r = await browse(peer, path);
    if (!r.ok) return r.error ?? "Could not open a folder.";
    for (const k of r.entries) {
      if (files >= 5000) return "Stopped after 5000 files.";
      if (k.d) {
        const err = await walk(k.p, `${rel}/${cleanName(k.n)}`, depth + 1);
        if (err) return err;
      } else {
        onFile?.(k.n, files);
        const res = await getFile(peer, k.p, `${DOWNLOAD_DIR}/${rel}/${cleanName(k.n)}`);
        if (!res.ok) return res.error ?? `Could not get ${k.n}.`;
        files++;
      }
    }
    return null;
  };
  const err = await walk(e.p, cleanName(e.n), 0);
  return { ok: !err, files, error: err ?? undefined };
}
export async function fetchFile(peer: Peer, e: Entry): Promise<Reply> {
  return getFile(peer, e.p, `${destFolder(e.n, getConfig().sort)}/${e.n.replace(/[\\/:*?"<>|]/g, "_")}`);
}

/** What is copied on the phone right now (only works while Diablo is in front). */
export const clipboardNow = (): string => {
  try {
    return nativeLink()?.clipboardText() ?? "";
  } catch {
    return "";
  }
};

export const setSort = (on: boolean): void => nativeLink()?.setSort(on);

/** Opens a folder in the phone's file manager (falls back to saying so when none can). */
export async function openFolder(path: string): Promise<boolean> {
  try {
    await Linking.openURL(folderUri(path));
    return true;
  } catch {
    return false;
  }
}

export type Progress = { name: string; total: number; done: number; active: boolean; dir: "send" | "receive"; who: string };
export function progress(): Progress {
  try {
    const p = JSON.parse(nativeLink()?.progress() ?? "{}");
    return { name: String(p.name ?? ""), total: Number(p.total) || 0, done: Number(p.done) || 0, active: !!p.active, dir: p.dir === "receive" ? "receive" : "send", who: String(p.who ?? "") };
  } catch {
    return { name: "", total: 0, done: 0, active: false, dir: "send", who: "" };
  }
}

export async function loadReceived(): Promise<Received[]> {
  return parseReceived(await kv.getItem(RECEIVED_KEY));
}
export async function saveReceived(list: Received[]): Promise<void> {
  await kv.setItem(RECEIVED_KEY, JSON.stringify(list));
}
/** Moves what other phones sent (kept by the phone while Diablo was closed) into the Received list. Returns the list and whether a new phone was paired. */
let keyRequestHandler: ((message: string) => Promise<boolean>) | null = null;
export const onKeyRequest = (fn: ((message: string) => Promise<boolean>) | null): void => { keyRequestHandler = fn; };
let commandHandler: ((cmd: string, text: string) => void) | null = null;
export const onPcCommand = (fn: ((cmd: string, text: string) => void) | null): void => { commandHandler = fn; };
export async function pullInbox(): Promise<{ list: Received[]; paired: string[] }> {
  const n = nativeLink();
  const list = await loadReceived();
  if (!n) return { list, paired: [] };
  let raw: unknown = [];
  try {
    raw = JSON.parse(n.takeInbox());
  } catch {
    raw = [];
  }
  const all = Array.isArray(raw) ? (raw as Array<{ kind?: string; title?: string; text?: string; auto?: boolean; due?: string; id?: string; base?: number; time?: string; repeat?: string }>) : [];
  void logInbox(all as Parameters<typeof logInbox>[0]);
  void syncQueueLog(listQueue(), (pid) => peerName(pid, getConfig().peers));
  // Notes and tasks typed on the PC go straight into Diablo.
  const auto = all.filter((i) => i.auto && (i.kind === "note" || i.kind === "task" || i.kind === "noteedit" || i.kind === "taskdone" || i.kind === "alarm" || i.kind === "alarmdel" || i.kind === "command" || i.kind === "clip" || i.kind === "quiet" || i.kind === "brain"));
  if (auto.length) {
    const { addNote, addTask, updateNote, completeTask, loadTasks, loadNotes } = await import("./storage");
    for (const a of auto) {
      const text = String(a.text ?? "") || String(a.title ?? "");
      if (a.kind === "clip") {
        // The text is already on the clipboard (the link service did that); keep it in the recent copies.
        void import("./shared-devices").then((m) => { m.noteReceivedClip(text); void m.rememberClip(text, String((a as { from?: string }).from ?? "")); });
        continue;
      }
      if (a.kind === "brain") { void import("./brain-study").then((m) => m.receiveBrain(text, String((a as { from?: string }).from ?? ""))); continue; }
      if (a.kind === "quiet") { void kv.setItem("diablo.quietOn", text === "on" ? "1" : "0"); continue; }
      if (a.kind === "noteedit") {
        if (!a.id) continue;
        const cur = (await loadNotes(kv)).find((x) => x.id === String(a.id));
        if (cur?.locked || cur?.private) continue;
        const stamp = cur ? Number(cur.updatedAt) || Date.parse(String(cur.updatedAt ?? "")) || 0 : 0;
        const plan = planNoteEdit(cur ? { updatedAt: stamp } : undefined, typeof a.base === "number" ? a.base : undefined);
        // Changed on the phone since the computer read it: keep both, never lose either.
        if (plan === "copy" || plan === "missing") await addNote(kv, String(a.text ?? ""), `${cur?.title || "Note"} (from computer)`);
        else await updateNote(kv, String(a.id), { text: String(a.text ?? "") });
        continue;
      }
      if (a.kind === "command") { commandHandler?.(String((a as { cmd?: string }).cmd ?? ""), String(a.text ?? "")); continue; }
      if (a.kind === "alarm" || a.kind === "alarmdel") {
        const { createAlarm, cancelAlarms } = await import("./alarm-store");
        const { alarmScheduler } = await import("./alarm-scheduler");
        if (a.kind === "alarmdel") { if (a.id) await cancelAlarms(kv, alarmScheduler, String(a.id)); continue; }
        const m = /^(\d{1,2}):(\d{2})$/.exec(String(a.time ?? ""));
        if (!m) continue;
        const rep = String(a.repeat ?? "none");
        await createAlarm(kv, alarmScheduler, { hour: Number(m[1]), minute: Number(m[2]), label: String(a.title ?? "") || undefined, repeat: rep === "daily" || rep === "weekdays" ? rep : "none" });
        continue;
      }
      if (a.kind === "taskdone") {
        const id = String(a.id ?? "");
        if (id && (await loadTasks(kv)).some((t) => t.id === id && !t.done && !t.dropped)) await completeTask(kv, id);
        continue;
      }
      if (a.kind === "note") await addNote(kv, text, String(a.title ?? "") || undefined);
      else await addTask(kv, (String(a.title ?? "") || text).slice(0, 160), undefined, { source: "user" });
    }
    try {
      if (auto.some((a) => a.kind === "task")) void import("./reminders").then((m) => m.rescheduleReminders(kv));
      const { notesChanged } = await import("./notes-events");
      notesChanged();
    } catch (e) { reportError("link", e); }
    void syncPcSnapshot();
  }
  const keyReqs = all.filter((i) => i.kind === "keyrequest").map((i) => ({ pid: String((i as { pid?: string }).pid ?? ""), name: String(i.title ?? "") }));
  if (keyReqs.length && keyRequestHandler) void answerKeyRequests(keyReqs, keyRequestHandler);
  for (const x of all as Array<{ kind?: string; title?: string; text?: string; pid?: string; pc?: boolean }>) {
    if (x.kind === "keyproblem") noteNeedsReconnect(String(x.pid ?? ""), String(x.title ?? "") || "Your other device", !!x.pc);
    else if (x.kind === "reconnect") reconnectListener?.({ kind: "request", pid: String(x.pid ?? ""), name: String(x.title ?? "") || "Your other phone", sas: String(x.text ?? "") });
  }
  const items = all.filter((i) => !i.auto && i.kind !== "reconnect" && i.kind !== "keyproblem" && i.kind !== "keyrequest");
  const paired = items.filter((i) => i.kind === "paired").map((i) => String(i.title ?? "Phone"));
  if (!items.length) return { list, paired: [] };
  const next = mergeReceived(list, items);
  await saveReceived(next);
  for (const it of items) {
    if (it.kind !== "file") continue;
    const path = String((it as { path?: string }).path ?? "");
    const ver = updateVersionOf(path.split("/").pop() ?? "");
    if (ver && path) updateListener?.({ path, ver, from: String((it as { from?: string }).from ?? "your other phone") });
  }
  return { list: next, paired };
}

export type UpdateOffer = { path: string; ver: string; from: string };
let updateListener: ((u: UpdateOffer) => void) | null = null;
/** The chat screen listens here to show "Newer Diablo received" when a paired phone sent its update. */
export const onUpdateOffer = (fn: ((u: UpdateOffer) => void) | null): void => {
  updateListener = fn;
};

/** Brings the connection back whenever the app opens, if a phone or PC is paired. */
export const ensureLink = (): void => {
  try {
    nativeLink()?.ensure();
  } catch (e) { reportError("link", e); }
};

export function startPcPairing(): { pin: string; port: number } | null {
  try {
    const r = JSON.parse(nativeLink()?.pcPairStart() ?? "");
    return { pin: String(r.pin), port: Number(r.port) || 8780 };
  } catch {
    return null;
  }
}
/** The phone scanned a PC page's QR code. Returns the PC's name, or "" when the code was old or unknown. */
export const approvePc = (token: string): string => {
  try {
    return nativeLink()?.pcApprove(token) ?? "";
  } catch {
    return "";
  }
};
export const stopPcPairing = (): void => nativeLink()?.pcPairStop();

/** Puts a note, link or file where the PC page can pick it up. */
export const sendToPc = (kind: "note" | "link" | "text" | "file", title: string, text: string, uri = "", size = 0): void => {
  nativeLink()?.outboxAdd(kind, title, text, uri, size);
  void (kind === "file" ? logSent("your PC", title, size, true) : logItem("to", kind, title, "your PC"));
};

/** Keeps the PC page's Notes and Tasks view up to date. */
let guardCache: Record<string, unknown> & { at: number } | null = null;
export async function syncPcSnapshot(): Promise<void> {
  const n = nativeLink();
  if (!n || (getConfig().pcs.length === 0 && getConfig().peers.length === 0)) return;
  try {
    const { loadNotes, loadTasks } = await import("./storage");
    const { loadAlarms } = await import("./alarm-store");
    const off = !shareOn(await kv.getItem(SHARE_KEY));
    const snap = JSON.parse(buildSnapshot((await loadNotes(kv)).filter((n) => !n.private), await loadTasks(kv), Date.now(), { off, cmds: cmdsOn(await kv.getItem(CMDS_KEY)), alarms: off ? [] : await loadAlarms(kv) })) as Record<string, unknown>;
    if (!off) {
      if (guardCache && Date.now() - guardCache.at < 10 * 60 * 1000) snap.guard = guardCache;
      else try {
        // A short security summary for the PC's Protection page. Only app names, scores and reasons; read on the phone.
        const { nativeJson, nativeBool } = await import("./phone-control");
        const sc = nativeJson("guardianScan", 6); const wt = nativeJson("guardianWatch");
        if (sc.ok) {
          const d = sc.data as { apps?: Array<{ name: string; score: number; reasons: string[] }>; scanned?: number; high?: number; medium?: number };
          const w = wt.ok ? (wt.data as { accessibility?: unknown; admins?: unknown; listeners?: unknown }) : {};
          snap.guard = guardCache = { at: Date.now(), scanned: d.scanned ?? 0, high: d.high ?? 0, medium: d.medium ?? 0, monitoring: nativeBool("guardianMonitoring"), apps: (d.apps ?? []).filter((a) => a.score >= 25).slice(0, 5).map((a) => ({ name: a.name, score: a.score, reasons: a.reasons.slice(0, 2) })), accessibility: w.accessibility ?? [], admins: w.admins ?? [], listeners: w.listeners ?? [] };
        }
      } catch (e) { reportError("link", e); }
    }
    n.setSnapshot(JSON.stringify(snap));
  } catch (e) { reportError("link", e); }
}

export const getCommands = async (): Promise<boolean> => cmdsOn(await kv.getItem(CMDS_KEY));
export async function setCommands(on: boolean): Promise<void> {
  await kv.setItem(CMDS_KEY, on ? "1" : "0");
  await syncPcSnapshot();
}

/** A computer asked for the AI keys: ask the person, and only on Allow send them back over the encrypted link. */
let keyAsking = false;
export async function answerKeyRequests(reqs: Array<{ pid: string; name: string }>, confirm: (message: string) => Promise<boolean>): Promise<void> {
  if (keyAsking || !reqs.length) return;
  keyAsking = true;
  try {
    const seen = new Set<string>();
    for (const rq of reqs) {
      if (seen.has(rq.pid)) continue;
      seen.add(rq.pid);
      const peer = getConfig().peers.find((p) => p.pid === rq.pid);
      if (!peer) continue;
      const { getToken: getBuilderToken } = await import("./builder");
      const builderToken = await getBuilderToken();
      const ok = await confirm(`${peer.name} wants to use your AI keys (Gemini, Groq and so on) so it can chat with Diablo's AI.${builderToken ? " It also gets your GitHub token, so Diablo Builder can work on that computer." : ""} They are sent only to that paired computer, over the private link. Allow?`);
      if (!ok) continue;
      const { loadSettings } = await import("./settings");
      const { PROVIDER_ORDER } = await import("../shared/providers");
      const { getKey } = await import("./providers-store");
      const settings = await loadSettings(kv);
      const keys: Array<{ id: string; apiKey: string; model?: string }> = [];
      for (const id of PROVIDER_ORDER) { const k = await getKey(id); if (k) keys.push({ id, apiKey: k, model: settings.models[id] }); }
      if (!keys.length) { await confirm("You have not saved any AI keys on this phone yet, so there is nothing to send."); continue; }
      await ask(peer, { op: "item", kind: "keys", title: "", text: keyPackage(keys) });
      if (builderToken) await ask(peer, { op: "item", kind: "ghtoken", title: "", text: builderToken });
    }
  } finally { keyAsking = false; }
}

export const getShareNotes = async (): Promise<boolean> => shareOn(await kv.getItem(SHARE_KEY));
export async function setShareNotes(on: boolean): Promise<void> {
  await kv.setItem(SHARE_KEY, on ? "1" : "0");
  await syncPcSnapshot();
}

const MAX_SEND_FILES = 1_000_000_000;
/** Turns what was selected in Files (files and folders) into a flat list of files, each remembering the folder it came from. */
/** Files shows paths from the storage root ("Download/a.apk"); sending needs the full location on the phone. */
const fullPath = (p: string): string => toFullPath(p, absolutePath);
export function expandForSend(items: Array<{ path: string; name: string; dir: boolean; size: number; modified?: number }>): { files: SharedFile[]; truncated: boolean } {
  const files: SharedFile[] = [];
  let truncated = false;
  const walk = (dir: string, rel: string, depth: number) => {
    if (depth > 8) return;
    const r = browseLocal(dir, false);
    if (!r.ok) return;
    for (const k of r.items) {
      if (files.length >= MAX_SEND_FILES) {
        truncated = true;
        return;
      }
      if (k.dir) walk(k.path, `${rel}/${k.name}`, depth + 1);
      else files.push({ path: fullPath(k.path), name: k.name, mime: "", size: k.size, rel, mt: k.modified });
    }
  };
  for (const it of items) {
    if (it.dir) walk(it.path, it.name, 0);
    else if (files.length < MAX_SEND_FILES) files.push({ path: fullPath(it.path), name: it.name, mime: "", size: it.size, mt: it.modified });
    else truncated = true;
  }
  return { files, truncated };
}

/** True once after the Quick Settings tile "Send to my phone" was tapped. */
export const takeTileRequest = (): boolean => {
  try {
    return !!nativeLink()?.takeTileRequest?.();
  } catch {
    return false;
  }
};

export type PeerCheck = { ok: boolean; unreachable: boolean; ms: number; v: number; ver: string; free: number; error: string };
/** Says hello to one paired phone and reports what came back. */
export async function checkPeer(peer: Peer): Promise<PeerCheck> {
  const bad: PeerCheck = { ok: false, unreachable: true, ms: 0, v: 0, ver: "", free: -1, error: "" };
  try {
    return { ...bad, ...JSON.parse((await nativeLink()?.checkPeer(peer.pid)) ?? "{}") };
  } catch {
    return bad;
  }
}
export type RefreshResult = { state: "ok" | "key" | "unreachable"; ms: number; ver: string; error: string };
/** Looks for the phone again (keeping the saved key) and says what it found. */
export async function refreshPeer(peer: { pid: string }): Promise<RefreshResult> {
  try {
    const r = JSON.parse((await nativeLink()?.refreshPeer(peer.pid)) ?? "{}");
    return { state: r.state === "ok" || r.state === "key" ? r.state : "unreachable", ms: Number(r.ms) || 0, ver: String(r.ver ?? ""), error: String(r.error ?? "") };
  } catch {
    return { state: "unreachable", ms: 0, ver: "", error: "" };
  }
}
export async function reconnectStart(pid: string): Promise<{ ok: boolean; sas: string; name: string; error: string }> {
  try {
    const r = JSON.parse((await nativeLink()?.reconnectStart(pid)) ?? "{}");
    return { ok: !!r.ok, sas: String(r.sas ?? ""), name: String(r.name ?? ""), error: String(r.error ?? "") };
  } catch {
    return { ok: false, sas: "", name: "", error: "This version cannot reconnect." };
  }
}
export async function reconnectWait(pid: string): Promise<{ ok: boolean; error: string }> {
  try {
    const r = JSON.parse((await nativeLink()?.reconnectWait(pid)) ?? "{}");
    return { ok: !!r.ok, error: String(r.error ?? "") };
  } catch {
    return { ok: false, error: "Could not finish." };
  }
}
export const reconnectApprove = (pid: string, yes: boolean): boolean => {
  try {
    return !!nativeLink()?.reconnectApprove(pid, yes);
  } catch {
    return false;
  }
};
/** Devices whose saved connection really stopped working. Shown as a quiet row in Devices, never as a pop-up. Forgotten after 15 minutes without a new report. */
const needs = new Map<string, { name: string; pc: boolean; at: number }>();
const noteNeedsReconnect = (pid: string, name: string, pc: boolean): void => {
  if (pid) needs.set(pid, { name, pc, at: Date.now() });
};
export const needsReconnect = (pid: string): { name: string; pc: boolean } | null => {
  const n = needs.get(pid);
  if (!n || Date.now() - n.at > 15 * 60 * 1000) return null;
  return { name: n.name, pc: n.pc };
};
export const clearNeedsReconnect = (pid: string): void => {
  needs.delete(pid);
};
export type ReconnectEvent = { kind: "request" | "problem"; pid: string; name: string; sas: string };
let reconnectListener: ((e: ReconnectEvent) => void) | null = null;
/** The chat screen listens here: another phone asked to reconnect, or the saved key with a phone stopped working. */
export const onReconnect = (fn: ((e: ReconnectEvent) => void) | null): void => {
  reconnectListener = fn;
};

/** Runs every step a file needs, one by one, and says which one fails and what to do. */
export async function runSelfCheck(peer: { pid: string }): Promise<SelfStep[]> {
  try {
    const r = parseSelfCheck((await nativeLink()?.selfCheck(peer.pid)) ?? "[]");
    return r.length ? r : [{ t: "Self-check", ok: false, note: "This version cannot run it." }];
  } catch {
    return [{ t: "Self-check", ok: false, note: "It could not run." }];
  }
}
export type TestResult = { ok: boolean; ms: number; error: string };
/** Sends one tiny file right now and says whether it arrived, and if not, why. */
export async function sendTestFile(peer: Peer): Promise<TestResult> {
  try {
    const r = JSON.parse((await nativeLink()?.testFile(peer.pid)) ?? "{}");
    return { ok: !!r.ok, ms: Number(r.ms) || 0, error: String(r.error ?? "") };
  } catch {
    return { ok: false, ms: 0, error: "This version cannot send a test file." };
  }
}
export type PullResult = { ok: boolean; got: number; error: string; unreachable: boolean };
/** Asks the other phone (or every paired phone) for the files and notes it has waiting for this one, and fetches them. */
export async function pullPending(pid = ""): Promise<PullResult> {
  try {
    const r = JSON.parse((await nativeLink()?.pullNow(pid)) ?? "{}");
    return { ok: !!r.ok, got: Number(r.got) || 0, error: String(r.error ?? ""), unreachable: !!r.unreachable };
  } catch {
    return { ok: false, got: 0, error: "This version cannot fetch files.", unreachable: false };
  }
}
/** This phone's network addresses (Wi-Fi or its own hotspot) and free space. */
export function networkInfo(): { ips: string[]; free: number } {
  try {
    const p = JSON.parse(nativeLink()?.networkInfo() ?? "{}");
    return { ips: Array.isArray(p.ips) ? p.ips.map(String) : [], free: Number(p.free) || -1 };
  } catch {
    return { ips: [], free: -1 };
  }
}
export const batteryOk = (): boolean => {
  try {
    return !!nativeLink()?.batteryOk?.();
  } catch {
    return false;
  }
};
export const manufacturer = (): string => {
  try {
    return nativeLink()?.manufacturer?.() ?? "";
  } catch {
    return "";
  }
};
export const openBatterySettings = (): boolean => {
  try {
    return !!nativeLink()?.openBatterySettings?.();
  } catch {
    return false;
  }
};
export type LogEntry = { ts: number; kind: "sent" | "received" | "failed"; name: string; peer: string; note: string };
export function sendLog(n = 100): LogEntry[] {
  try {
    return (JSON.parse(nativeLink()?.logTail(n) ?? "[]") as LogEntry[]).filter((e) => e && typeof e.ts === "number");
  } catch {
    return [];
  }
}
export const clearSendLog = (): void => {
  try {
    nativeLink()?.logClear();
  } catch {
    /* nothing to clear */
  }
};
/** Many small files (a whole folder) go as one zip so they do not each wait and retry on their own. */
export const PACK_OVER = 100;
export async function packFiles(files: SendFile[]): Promise<SendFile[]> {
  if (files.length <= PACK_OVER) return files;
  if (files.some((f) => f.uri.startsWith("content:"))) return files; // addresses from other apps are copied one by one by the send list
  const n = nativeLink();
  if (!n) return files;
  try {
    const top = (files[0].rel ?? "").split("/")[0] || "Diablo files";
    const r = JSON.parse(await n.packZip(JSON.stringify(files.map((f) => ({ path: f.uri, name: f.name, rel: f.rel ?? "" }))), `${top}.zip`));
    if (r.ok) return [{ uri: String(r.path), name: `${top}.zip`, size: Number(r.size) || 0 }];
  } catch {
    /* fall back to one by one */
  }
  return files;
}

/** Stops this phone ringing (the other phone used "Find that phone"). */
export const stopRinging = (): void => {
  try {
    nativeLink()?.stopRing();
  } catch {
    /* already quiet */
  }
};
/** Tells the background watcher whether to offer new files in notifications. */
export const setOffersNative = (on: boolean): void => {
  try {
    nativeLink()?.setOffers?.(on);
  } catch {
    /* older build */
  }
};

/** Whether new screenshots (and camera photos) are sent to the other phone without asking. */
export type AutoSend = "off" | "shots" | "all";
export const getAutoSend = (): AutoSend => {
  try {
    const v = nativeLink()?.getAutoSend?.();
    return v === "shots" || v === "all" ? v : "off";
  } catch {
    return "off";
  }
};
/** Devices that receive automatic screenshots; null = nothing chosen yet (all paired devices). */
export const getAutoTargets = (): string[] | null => {
  try {
    const v = nativeLink()?.getAutoTargets?.();
    return v === undefined || v === "*" ? null : v.split(",").filter(Boolean);
  } catch {
    return null;
  }
};
export const setAutoTargets = (pids: string[]): void => {
  try {
    nativeLink()?.setAutoTargets?.(pids.join(","));
  } catch {
    /* an older build */
  }
};
export const setAutoSend = (mode: AutoSend): void => {
  try {
    nativeLink()?.setAutoSend?.(mode);
  } catch {
    /* an older build */
  }
};

// ---- Live status of each device (online + battery) for the Devices list ----
const liveMap = new Map<string, PeerLive>();
const lastFind = new Map<string, number>();
export const peerLive = (pid: string): PeerLive | undefined => liveMap.get(pid);
/** Asks each device one tiny question (no searching on the network, so it is cheap) and remembers the answer. */
export async function pollPeers(peers: Peer[]): Promise<void> {
  const n = nativeLink();
  if (!n) return;
  await Promise.all(
    peers.map(async (p) => {
      let r: Reply | null = null;
      try {
        if (p.host) r = asReply(await n.call(p.pid, p.host, p.port || 8765, JSON.stringify({ op: "hello" }), "", ""));
        if ((!r || !r.ok) && Date.now() - (lastFind.get(p.pid) ?? 0) > 60000) {
          lastFind.set(p.pid, Date.now());
          const found = await n.find(p.pid);
          if (found) { const f = JSON.parse(found) as { host: string; port: number }; r = asReply(await n.call(p.pid, f.host, f.port, JSON.stringify({ op: "hello" }), "", "")); }
        }
      } catch { r = null; }
      if (r?.ok) learnOwner(p.pid, r.name);
      liveMap.set(p.pid, applyPoll(liveMap.get(p.pid), r, Date.now()));
    }),
  );
}
