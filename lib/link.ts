/** Private sharing between the user's own phones (modules/diablo-link). Everything is end-to-end sealed and stays on the local network. */
import { Platform } from "react-native";

import { kv } from "./storage";
import { mergeReceived, parseConfig, parseNearby, parseReceived, RECEIVED_KEY, type LinkConfig, type Nearby, type Peer, type Received } from "../shared/link";

type Native = {
  config(): string;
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
};

export function nativeLink(): Native | null {
  try {
    return (globalThis as unknown as { expo?: { modules?: { DiabloLink?: Native } } }).expo?.modules?.DiabloLink ?? null;
  } catch {
    return null;
  }
}
export const hasLink = (): boolean => Platform.OS === "android" && !!nativeLink();

export const getConfig = (): LinkConfig => {
  const n = nativeLink();
  return n ? parseConfig(n.config()) : { name: "My phone", on: false, roots: [], peers: [] };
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
      r = { ok: false, error: "Could not find that phone. Turn on Ready to receive there, on the same Wi-Fi.", unreachable: true };
    }
  }
  return r;
}

export type SendFile = { uri: string; name: string; size: number };
export async function sendFile(peer: Peer, f: SendFile): Promise<Reply> {
  return ask(peer, { op: "put", name: f.name, size: f.size }, f.uri);
}
export const sendItem = (peer: Peer, kind: "note" | "task" | "link" | "text", title: string, text: string): Promise<Reply> => ask(peer, { op: "item", kind, title, text });
export const ringPhone = (peer: Peer): Promise<Reply> => ask(peer, { op: "ring" });
export const hello = (peer: Peer): Promise<Reply> => ask(peer, { op: "hello" });

export type Entry = { n: string; d: boolean; s: number; p: string };
export async function browse(peer: Peer, path: string): Promise<{ ok: boolean; error?: string; path: string; entries: Entry[] }> {
  const r = await ask(peer, { op: "list", path });
  if (!r.ok) return { ok: false, error: r.error, path, entries: [] };
  return { ok: true, path: String(r.path ?? path), entries: Array.isArray(r.entries) ? (r.entries as Entry[]) : [] };
}
export const DOWNLOAD_DIR = "/storage/emulated/0/Download/Diablo Link";
export async function fetchFile(peer: Peer, e: Entry): Promise<Reply> {
  return ask(peer, { op: "get", path: e.p }, "", `${DOWNLOAD_DIR}/${e.n.replace(/[\\/:*?"<>|]/g, "_")}`);
}

export function progress(): { name: string; total: number; done: number; active: boolean } {
  try {
    const p = JSON.parse(nativeLink()?.progress() ?? "{}");
    return { name: String(p.name ?? ""), total: Number(p.total) || 0, done: Number(p.done) || 0, active: !!p.active };
  } catch {
    return { name: "", total: 0, done: 0, active: false };
  }
}

export async function loadReceived(): Promise<Received[]> {
  return parseReceived(await kv.getItem(RECEIVED_KEY));
}
export async function saveReceived(list: Received[]): Promise<void> {
  await kv.setItem(RECEIVED_KEY, JSON.stringify(list));
}
/** Moves what other phones sent (kept by the phone while Diablo was closed) into the Received list. Returns the list and whether a new phone was paired. */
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
  const items = Array.isArray(raw) ? (raw as Array<{ kind?: string; title?: string }>) : [];
  const paired = items.filter((i) => i.kind === "paired").map((i) => String(i.title ?? "Phone"));
  if (!items.length) return { list, paired: [] };
  const next = mergeReceived(list, items);
  await saveReceived(next);
  return { list: next, paired };
}
