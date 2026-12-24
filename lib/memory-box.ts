/** Diablo's memory file: lock everything Diablo knows with a password, save or send it, and restore it on a new phone. */
import * as FileSystem from "expo-file-system/legacy";
import * as SecureStore from "expo-secure-store";

import { exportActivity, importActivity, logActivity } from "./activity";
import { METER_KEY, mirrorMeter, restoreMeter } from "./data-meter";
import { buildMemory, mergeKey, parseMemory, todayName, MEMORY_KEYS } from "../shared/memory-box";
import { callAsync } from "./files-api";
import { getConfig, sendFile, sendToPc } from "./link";
import { kv } from "./storage";

const ACT = "diablo.act2.all";
const PW = "diablo.mem.pw";
const AUTO = "diablo.mem.auto.v1";
const LAST = "diablo.mem.last.v1";
const DAY = 22 * 3600_000;

export type Locked = { ok: true; blob: string } | { ok: false; error: string };

export async function lockMemory(password: string, quiet = false): Promise<Locked> {
  if (password.length < 8) return { ok: false, error: "Use a password of at least 8 characters." };
  const values: Record<string, string | null> = {};
  await mirrorMeter();
  for (const k of MEMORY_KEYS) values[k] = k === ACT ? await exportActivity(kv).catch(() => null) : await kv.getItem(k).catch(() => null);
  const text = JSON.stringify(buildMemory(values, getConfig().name));
  const r = await callAsync("memorySeal", password, text);
  const d = r.data as { ok?: boolean; blob?: string; error?: string } | undefined;
  if (r.ok && d?.ok && d.blob) { if (!quiet) void logActivity({ tool: "backup", cat: "backup", summary: "Made a locked backup of everything Diablo knows" }); return { ok: true, blob: d.blob }; }
  return { ok: false, error: d?.error || r.error || "Could not lock the backup." };
}

/** Opens a memory file and puts what is in it on this phone. Lists are joined, nothing already here is thrown away. */
export async function restoreMemory(password: string, blob: string): Promise<{ ok: true; count: number; from: string } | { ok: false; error: string }> {
  const r = await callAsync("memoryOpen", password, blob);
  const d = r.data as { ok?: boolean; text?: string; error?: string } | undefined;
  if (!r.ok || !d?.ok || !d.text) return { ok: false, error: d?.error || r.error || "The password is not right, or the file is damaged." };
  const mem = parseMemory(d.text);
  if (!mem) return { ok: false, error: "That file is not a Diablo memory file." };
  let count = 0;
  for (const [k, v] of Object.entries(mem.keys)) {
    if (k === ACT) { count += await importActivity(kv, v); continue; }
    if (k === METER_KEY) { count += restoreMeter(v); continue; }
    const local = await kv.getItem(k).catch(() => null);
    const next = mergeKey(local, v);
    if (next !== local) { await kv.setItem(k, next); count++; }
  }
  void logActivity({ tool: "backup", cat: "backup", summary: `Restored a locked backup from ${mem.from} (${count} items)` });
  return { ok: true, count, from: mem.from };
}

/** Opens a backup only to see whether the password fits and the file is whole. Nothing on this phone changes. */
export async function checkMemory(password: string, blob: string): Promise<{ ok: true; from: string } | { ok: false; error: string }> {
  const r = await callAsync("memoryOpen", password, blob);
  const d = r.data as { ok?: boolean; text?: string; error?: string } | undefined;
  if (!r.ok || !d?.ok || !d.text) return { ok: false, error: "Wrong password, or the file is damaged." };
  const mem = parseMemory(d.text);
  return mem ? { ok: true, from: mem.from } : { ok: false, error: "That file is not a Diablo backup." };
}

export const autoBackupOn = async (): Promise<boolean> => (await kv.getItem(AUTO).catch(() => null)) !== "off" && !!(await SecureStore.getItemAsync(PW).catch(() => null));
export async function rememberPassword(password: string): Promise<void> { await SecureStore.setItemAsync(PW, password); await kv.setItem(AUTO, "on"); }
export async function setAutoBackup(on: boolean): Promise<void> { await kv.setItem(AUTO, on ? "on" : "off"); }
export async function forgetPassword(): Promise<void> { await SecureStore.deleteItemAsync(PW).catch(() => undefined); }
export const lastBackup = async (): Promise<number> => Number(await kv.getItem(LAST).catch(() => null)) || 0;

/** About once a day: a fresh locked copy goes to the paired PC and phones, so a lost phone never means starting again. */
export async function runAutoBackup(force = false): Promise<boolean> {
  try {
    const pw = await SecureStore.getItemAsync(PW);
    if (!pw || (await kv.getItem(AUTO)) === "off") return false;
    if (!force && Date.now() - (await lastBackup()) < DAY) return false;
    const cfg = getConfig();
    if (!cfg.peers.length && !cfg.pcs.length) return false;
    const locked = await lockMemory(pw, true);
    if (!locked.ok) { void logActivity({ tool: "backup", cat: "backup", ok: false, summary: `The daily locked backup could not be made: ${locked.error}` }); return false; }
    const name = todayName();
    const uri = `${FileSystem.cacheDirectory}${name}`;
    await FileSystem.writeAsStringAsync(uri, locked.blob, { encoding: FileSystem.EncodingType.UTF8 });
    const size = (await FileSystem.getInfoAsync(uri)).exists ? locked.blob.length : 0;
    for (const p of cfg.peers) await sendFile(p, { uri, name, size }).catch(() => undefined);
    if (cfg.pcs.length) sendToPc("file", name, "", uri, size);
    await kv.setItem(LAST, String(Date.now()));
    void logActivity({ tool: "backup", cat: "backup", summary: `Made the daily locked backup and sent it to ${cfg.peers.length + cfg.pcs.length} device${cfg.peers.length + cfg.pcs.length === 1 ? "" : "s"}`, size });
    return true;
  } catch (e) {
    void logActivity({ tool: "backup", cat: "backup", ok: false, summary: `The daily locked backup failed: ${e instanceof Error ? e.message.slice(0, 120) : "unknown problem"}` });
    return false;
  }
}
