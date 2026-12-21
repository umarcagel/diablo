/** Private sharing between the user's own phones: pairing codes, folders, received items, sizes. Pure logic, unit tested. */
export type Peer = { pid: string; name: string; host: string; port: number; nick?: string; owner?: string };
export type Pc = { id: string; name: string; seen: number };
export type LinkConfig = { name: string; on: boolean; roots: string[]; peers: Peer[]; pcs: Pc[]; sort: boolean };
export type Nearby = { host: string; port: number; name: string; pairing: boolean };

/** Which paired devices get automatic screenshots. `stored` is the saved list of ids; null means nothing was chosen yet (all of them). */
export const autoTargets = (stored: string[] | null, peers: Peer[]): Peer[] => (stored === null ? peers : peers.filter((p) => stored.includes(p.pid)));

/** Tick or untick one device. A device paired later is never added by itself. */
export const toggleTarget = (stored: string[] | null, peers: Peer[], pid: string): string[] => {
  const base = stored ?? peers.map((p) => p.pid);
  return base.includes(pid) ? base.filter((x) => x !== pid) : [...base, pid];
};

/** "Off", or what is sent and where: "Screenshots → SM-A135F, My PC". */
export const autoLabel = (mode: "off" | "shots" | "all", stored: string[] | null, peers: Peer[]): string => {
  if (mode === "off") return "Off. Screenshots are only offered";
  const to = autoTargets(stored, peers).map((p) => p.name);
  return `${mode === "shots" ? "Screenshots" : "Screenshots and photos"} → ${to.length ? to.join(", ") : "no device chosen"}`;
};

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export const normalizeCode = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const isValidCode = (s: string): boolean => {
  const c = normalizeCode(s);
  return c.length === 8 && [...c].every((ch) => ALPHABET.includes(ch));
};
export const formatCode = (s: string): string => {
  const c = normalizeCode(s);
  return c.slice(0, 8);
};

export function parseConfig(raw: string): LinkConfig {
  try {
    const o = JSON.parse(raw);
    const peers: Peer[] = Array.isArray(o.peers)
      ? o.peers.filter((p: Peer) => p && typeof p.pid === "string").map((p: Peer) => ({ pid: p.pid, name: String(p.name || "Phone"), host: String(p.host ?? ""), port: Number(p.port) || 0 }))
      : [];
    const pcs: Pc[] = Array.isArray(o.pcs)
      ? o.pcs.filter((p: Pc) => p && typeof p.id === "string").map((p: Pc) => ({ id: p.id, name: String(p.name || "PC"), seen: Number(p.seen) || 0 }))
      : [];
    return { name: String(o.name || "My phone"), on: !!o.on, roots: Array.isArray(o.roots) ? o.roots.filter((r: unknown) => typeof r === "string") : [], peers, pcs, sort: o.sort !== false };
  } catch {
    return { name: "My phone", on: false, roots: [], peers: [], pcs: [], sort: true };
  }
}
export function parseNearby(raw: string): Nearby[] {
  try {
    const a = JSON.parse(raw);
    return Array.isArray(a) ? a.filter((n) => n && typeof n.host === "string").map((n) => ({ host: n.host, port: Number(n.port) || 8765, name: String(n.name || "Phone"), pairing: !!n.pairing })) : [];
  } catch {
    return [];
  }
}

export const SHARE_CHOICES = [
  { id: "downloads", label: "Downloads", path: "/storage/emulated/0/Download" },
  { id: "documents", label: "Documents", path: "/storage/emulated/0/Documents" },
  { id: "pictures", label: "Pictures", path: "/storage/emulated/0/Pictures" },
  { id: "camera", label: "Camera photos and videos", path: "/storage/emulated/0/DCIM" },
  { id: "movies", label: "Movies", path: "/storage/emulated/0/Movies" },
  { id: "music", label: "Music", path: "/storage/emulated/0/Music" },
  { id: "all", label: "Everything on this phone", path: "/storage/emulated/0" },
] as const;
export const isShared = (roots: string[], id: string): boolean => roots.includes(SHARE_CHOICES.find((c) => c.id === id)?.path ?? "\0");
export function toggleShared(roots: string[], id: string, on: boolean): string[] {
  const path = SHARE_CHOICES.find((c) => c.id === id)?.path;
  if (!path) return roots;
  const rest = roots.filter((r) => r !== path);
  return on ? [...rest, path] : rest;
}

export type ReceivedKind = "note" | "task" | "link" | "text" | "clip" | "file" | "ring";
export type Received = { id: string; ts: number; kind: ReceivedKind; title: string; text: string; path: string; size: number; from: string; done?: boolean };
export const RECEIVED_KEY = "diablo.link.received.v1";
export const MAX_RECEIVED = 200;
const KINDS: ReceivedKind[] = ["note", "task", "link", "text", "clip", "file", "ring"];

export function parseReceived(raw: string | null): Received[] {
  try {
    const a = JSON.parse(raw ?? "[]");
    return Array.isArray(a) ? a.filter((r) => r && KINDS.includes(r.kind) && typeof r.id === "string") : [];
  } catch {
    return [];
  }
}
/** New items from the phone's inbox (kinds "paired" are not for the list), newest first, capped. */
export function mergeReceived(list: Received[], inbox: unknown): Received[] {
  const add: Received[] = [];
  if (Array.isArray(inbox)) {
    for (const x of inbox as Array<Record<string, unknown>>) {
      if (!x || !KINDS.includes(x.kind as ReceivedKind)) continue;
      const ts = Number(x.ts) || Date.now();
      add.push({ id: `${ts}-${add.length}-${list.length}`, ts, kind: x.kind as ReceivedKind, title: String(x.title ?? "").slice(0, 200), text: String(x.text ?? ""), path: String(x.path ?? ""), size: Number(x.size) || 0, from: String(x.from ?? ""), done: false });
    }
  }
  return [...add.reverse(), ...list].slice(0, MAX_RECEIVED);
}

export function humanSize(n: number): string {
  if (n < 1024) return `${n} B`;
  const u = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}
export const percent = (done: number, total: number): number => (total > 0 ? Math.max(0, Math.min(100, Math.floor((done * 100) / total))) : 0);

export function titleOf(text: string, fallback = "Note"): string {
  const first = text.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return (first || fallback).slice(0, 80);
}
export const fileNameOf = (path: string): string => path.split("/").filter(Boolean).pop() ?? path;

/** "123456" -> "123 456". */
/** Codes are shown as one straight run of characters, never with a space or dash. */
export const formatPin = (p: string): string => p.replace(/\s+/g, "");

type Stamp = string | number;
const ms = (x: Stamp | undefined): number => (typeof x === "number" ? x : x ? Date.parse(x) || 0 : 0);
type SnapNote = { id?: string; title?: string; text: string; createdAt: Stamp; updatedAt?: Stamp; pinned?: boolean; deletedAt?: Stamp; erased?: boolean; locked?: boolean; private?: boolean; archivedAt?: Stamp };
export type SnapAlarm = { id: string; hour: number; minute: number; label?: string; repeat?: string; enabled: boolean; at?: string };
type SnapTask = { id?: string; title: string; done: boolean; due?: string; dueDate?: string; dropped?: boolean; createdAt: Stamp };
/** What the PC page shows of the notes and tasks: no deleted items, newest first, capped so the file stays small. */
export function buildSnapshot(notes: SnapNote[], tasks: SnapTask[], now = Date.now(), extra: { alarms?: SnapAlarm[]; off?: boolean; cmds?: boolean } = {}): string {
  // Switched off on the phone: nothing is shared, and the phone refuses changes from computers.
  if (extra.off) return JSON.stringify({ at: now, off: true, cmds: !!extra.cmds, notes: [], tasks: [], alarms: [] });
  const at = (x: SnapNote) => ms(x.updatedAt) || ms(x.createdAt);
  const n = notes
    .filter((x) => !x.deletedAt && !x.erased && !x.locked && !x.private && !x.archivedAt && (x.text || x.title))
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || at(b) - at(a))
    .slice(0, 300)
    .map((x) => ({ id: x.id ?? "", title: (x.title ?? "").slice(0, 200), text: x.text.slice(0, 12000), at: at(x) }));
  const t = tasks
    .filter((x) => !x.dropped && !x.done)
    .sort((a, b) => ms(b.createdAt) - ms(a.createdAt))
    .slice(0, 300)
    .map((x) => ({ id: x.id ?? "", title: x.title.slice(0, 300), done: false, due: x.dueDate ?? x.due ?? "" }));
  const al = (extra.alarms ?? []).slice(0, 60).map((a) => ({ id: a.id, time: `${String(a.hour).padStart(2, "0")}:${String(a.minute).padStart(2, "0")}`, label: (a.label ?? "").slice(0, 120), repeat: a.repeat ?? "none", on: !!a.enabled, at: a.at ?? "" }));
  return JSON.stringify({ at: now, cmds: !!extra.cmds, notes: n, tasks: t, alarms: al });
}

export type Scan = { kind: "pc"; token: string } | { kind: "phone"; host: string; port: number; code: string };
/** What a pairing QR code says: a PC page waiting to be approved, or a phone showing its code. Anything else is not ours. */
export function parseScan(text: string): Scan | null {
  const m = /^diablo:\/\/(pc|phone)\?(.*)$/.exec(text.trim());
  if (!m) return null;
  const q: Record<string, string> = {};
  for (const kv of m[2].split("&")) {
    const i = kv.indexOf("=");
    if (i > 0) q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
  }
  if (m[1] === "pc") return /^[0-9a-f]{32}$/.test(q.t ?? "") ? { kind: "pc", token: q.t } : null;
  const port = Number(q.p);
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(q.h ?? "") || !(port > 0 && port < 65536) || !isValidCode(q.c ?? "")) return null;
  return { kind: "phone", host: q.h, port, code: normalizeCode(q.c) };
}
export const phoneQrText = (host: string, port: number, code: string): string => `diablo://phone?h=${host}&p=${port}&c=${normalizeCode(code)}`;

const IMAGES = ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "bmp", "dng"];
const VIDEOS = ["mp4", "mkv", "mov", "avi", "webm", "3gp", "m4v"];
const AUDIO = ["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus", "amr"];
/** The folder a received file goes to. Same rule as the phone side (Arrivals.kt). */
export function destFolder(name: string, sorted: boolean): string {
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  const base = !sorted ? "Download" : IMAGES.includes(ext) ? "Pictures" : VIDEOS.includes(ext) ? "Movies" : AUDIO.includes(ext) ? "Music" : "Download";
  return `/storage/emulated/0/${base}/Diablo Link`;
}
/** A link that opens a folder in the phone's file manager. */
export const folderUri = (path: string): string => `content://com.android.externalstorage.documents/document/primary%3A${encodeURIComponent(path.replace(/^\/storage\/emulated\/0\//, "").replace(/\/+$/, ""))}`;
export const parentOf = (path: string): string => path.slice(0, Math.max(path.lastIndexOf("/"), 0));

/** A short stable id for "this exact file going to this exact phone", so a cut-off send can carry on. Needs the file's change time; without it a send always starts over. */
export function transferId(pid: string, rel: string, name: string, size: number, mt: number): string {
  if (!mt) return "";
  const text = `${pid}|${rel}|${name}|${size}|${mt}`;
  const h = (seed: number): string => {
    let x = seed >>> 0;
    for (let i = 0; i < text.length; i++) x = Math.imul(x ^ text.charCodeAt(i), 16777619) >>> 0;
    return x.toString(16).padStart(8, "0");
  };
  return h(2166136261) + h(7919);
}

export type QueueEntry = { id: string; pid: string; kind: "file" | "item"; title: string; size: number; state: "waiting" | "sending" | "failed"; error: string; tries: number; created: number };
export function parseQueue(raw: string): QueueEntry[] {
  try {
    const a = JSON.parse(raw);
    if (!Array.isArray(a)) return [];
    return a
      .filter((x) => x && typeof x.id === "string")
      .map((x) => ({
        id: String(x.id),
        pid: String(x.pid ?? ""),
        kind: x.kind === "item" ? ("item" as const) : ("file" as const),
        title: String(x.title ?? "").slice(0, 200),
        size: Number(x.size) || 0,
        state: x.state === "sending" || x.state === "failed" ? (x.state as "sending" | "failed") : ("waiting" as const),
        error: String(x.error ?? ""),
        tries: Number(x.tries) || 0,
        created: Number(x.created) || 0,
      }));
  } catch {
    return [];
  }
}
/** True when a location can be opened as it is: a full path, a content address or a file address. */
export const isFullPath = (p: string): boolean => /^(\/|content:|file:)/.test(p);
/** The Files page names things from the storage root ("Download/a.apk"); sending needs the full location. `resolve` turns the short form into the full one. */
export function toFullPath(p: string, resolve: (p: string) => string): string {
  const t = p.trim();
  if (isFullPath(t)) return t;
  const full = resolve(t);
  return full && isFullPath(full) ? full : t;
}
export type SelfStep = { t: string; ok: boolean; note: string };
export function parseSelfCheck(raw: string): SelfStep[] {
  try {
    const a = JSON.parse(raw);
    return Array.isArray(a) ? a.map((x) => ({ t: String(x?.t ?? ""), ok: !!x?.ok, note: String(x?.note ?? "") })).filter((x) => x.t) : [];
  } catch {
    return [];
  }
}

const QUEUE_KEEP_DAYS = 30;
/** One line under a waiting item: what is happening and how long it will keep trying. */
export function queueLine(e: QueueEntry, phone: string, now = Date.now()): string {
  if (e.state === "sending") return `Sending to ${phone}…`;
  if (e.state === "failed") return e.error || "Could not be sent";
  const left = Math.max(0, QUEUE_KEEP_DAYS - Math.floor((now - e.created) / 86400000));
  return `Waiting for ${phone} · keeps trying for ${left} more day${left === 1 ? "" : "s"}${e.error ? `. ${e.error}` : ""}`;
}

/** A received file that is a newer Diablo sent by a paired phone: its file name is Diablo-<version>.apk. Returns the version, or "". */
export function updateVersionOf(name: string): string {
  const m = /^Diablo-(\d+\.\d+\.\d+)(?: \(\d+\))?\.apk$/i.exec(name.trim());
  return m ? m[1] : "";
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** When something arrived: "Today 14:05", "Yesterday 09:12", or "9 Dec 2026, 16:20". */
export function whenLine(ts: number, now = Date.now()): string {
  if (!ts) return "";
  const d = new Date(ts);
  const t = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date(now)) - day(d)) / 86400000);
  if (diff === 0) return `Today ${t}`;
  if (diff === 1) return `Yesterday ${t}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${t}`;
}

/** A note edited on the computer: replace the text only if the phone's copy has not changed since the computer read it. Otherwise keep both. */
export function planNoteEdit(current: { updatedAt?: number } | undefined, base: number | undefined): "update" | "copy" | "missing" {
  if (!current) return "missing";
  if (base === undefined || base <= 0) return "update";
  return (current.updatedAt ?? 0) > base + 1000 ? "copy" : "update";
}

/** The switch on the phone for letting paired computers see and change notes, tasks and alarms. On unless turned off. */
export const SHARE_KEY = "diablo.link.share-notes";
export const shareOn = (raw: string | null | undefined): boolean => raw !== "0";

/** Switch for simple commands from a computer (say something, open an app). Off unless turned on. */
export const CMDS_KEY = "diablo.link.pc-commands";
export const cmdsOn = (raw: string | null | undefined): boolean => raw === "1";

/** What a computer's key request is allowed to take: only keys the person has saved, in a fixed small shape. */
export function keyPackage(keys: Array<{ id: string; apiKey: string; model?: string }>): string {
  return JSON.stringify({ v: 1, providers: keys.filter((k) => k.id && k.apiKey).slice(0, 8).map((k) => ({ id: k.id, apiKey: k.apiKey, model: k.model ?? "" })) });
}
