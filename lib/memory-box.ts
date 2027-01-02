/** Diablo's memory file: lock everything Diablo knows with a password, save or send it, and restore it on a new phone. */
import * as FileSystem from "expo-file-system/legacy";
import * as SecureStore from "expo-secure-store";

import { exportActivity, importActivity, logActivity } from "./activity";
import { METER_KEY, mirrorMeter, restoreMeter } from "./data-meter";
import { ARCHIVE_INDEX, backupGapMs, buildMemory, isArchiveKey, mergeKey, parseMemory, stampName, MEMORY_KEYS } from "../shared/memory-box";
import { callAsync } from "./files-api";
import { getConfig, sendFile, sendToPc } from "./link";
import { kv } from "./storage";

const ACT = "diablo.act2.all";
const PW = "diablo.mem.pw";
const AUTO = "diablo.mem.auto.v1";
const LAST = "diablo.mem.last.v1";

export type Locked = { ok: true; blob: string } | { ok: false; error: string };

export async function lockMemory(password: string, quiet = false): Promise<Locked> {
  if (password.length < 8) return { ok: false, error: "Use a password of at least 8 characters." };
  const values: Record<string, string | null> = {};
  await mirrorMeter();
  for (const k of MEMORY_KEYS) values[k] = k === ACT ? await exportActivity(kv).catch(() => null) : await kv.getItem(k).catch(() => null);
  // Older chat messages: every archive chunk goes in too.
  values[ARCHIVE_INDEX] = await kv.getItem(ARCHIVE_INDEX).catch(() => null);
  let idx: { count?: number } = {};
  try { idx = JSON.parse(values[ARCHIVE_INDEX] ?? "{}") as { count?: number }; } catch { /* no archives */ }
  for (let i = 0; i < (Number(idx.count) || 0); i++) values[`diablo.archive.v1.${i}`] = await kv.getItem(`diablo.archive.v1.${i}`).catch(() => null);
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
    if (k === ARCHIVE_INDEX) continue; // worked out below from the chunks that exist
    const next = mergeKey(local, v);
    if (next !== local) { await kv.setItem(k, next); count++; }
  }
  if (Object.keys(mem.keys).some(isArchiveKey)) {
    let n = 0;
    while ((await kv.getItem(`diablo.archive.v1.${n}`).catch(() => null)) !== null) n++;
    await kv.setItem(ARCHIVE_INDEX, JSON.stringify({ count: n }));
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

const BACKUPS = "backups/";
const BIG_BACKUPS = 200 * 1048576;

/** The locked copies kept on this phone are never removed by Diablo. When they grow large it says so once a day and waits for you. */
async function noteBackupSize(): Promise<void> {
  try {
    const dir = `${FileSystem.documentDirectory}${BACKUPS}`;
    let total = 0;
    for (const n of await FileSystem.readDirectoryAsync(dir)) { const i = await FileSystem.getInfoAsync(`${dir}${n}`); if (i.exists && !i.isDirectory) total += i.size ?? 0; }
    const day = new Date().toISOString().slice(0, 10);
    if (total > BIG_BACKUPS && (await kv.getItem("diablo.mem.bigwarn")) !== day) {
      await kv.setItem("diablo.mem.bigwarn", day);
      void logActivity({ tool: "backup", cat: "backup", summary: `The locked backup copies kept on this phone now take ${Math.round(total / 1048576)} MB. Diablo never deletes them by itself; tell it if you want the old ones cleared.`, size: total });
    }
  } catch { /* nothing to measure yet */ }
}

/**
 * A fresh locked copy, about twice a day when other devices are paired and once a day when not. It runs from the app and
 * also with the app closed (see background-task). The copy is always kept on this phone; paired devices get it through the
 * send queue, which keeps trying until it arrives. Everything, including every failure, goes to the activity log.
 */
export async function runAutoBackup(force = false): Promise<boolean> {
  try {
    const pw = await SecureStore.getItemAsync(PW).catch(() => null);
    if (!pw) return false; // no password set up yet: the person has not asked for automatic backups
    if ((await kv.getItem(AUTO)) === "off") return false;
    const cfg = getConfig();
    const targets = cfg.peers.length + cfg.pcs.length;
    if (!force && Date.now() - (await lastBackup()) < backupGapMs(targets)) return false;
    const locked = await lockMemory(pw, true);
    if (!locked.ok) { void logActivity({ tool: "backup", cat: "backup", ok: false, summary: `The locked backup could not be made: ${locked.error}` }); return false; }
    const name = stampName();
    const dir = `${FileSystem.documentDirectory}${BACKUPS}`;
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => undefined);
    const uri = `${dir}${name}`;
    await FileSystem.writeAsStringAsync(uri, locked.blob, { encoding: FileSystem.EncodingType.UTF8 });
    const size = (await FileSystem.getInfoAsync(uri)).exists ? locked.blob.length : 0;
    for (const p of cfg.peers) await sendFile(p, { uri, name, size }).catch((e) => logActivity({ tool: "backup", cat: "backup", ok: false, summary: `Could not hand the backup to a paired phone: ${e instanceof Error ? e.message.slice(0, 100) : "unknown problem"}` }));
    if (cfg.pcs.length) sendToPc("file", name, "", uri, size);
    await kv.setItem(LAST, String(Date.now()));
    void logActivity({ tool: "backup", cat: "backup", summary: targets ? `Made a locked backup, kept it on this phone and queued it for ${targets} paired device${targets === 1 ? "" : "s"} (it goes as soon as they can be reached)` : "Made a locked backup and kept it on this phone (no other device is paired yet)", size });
    void noteBackupSize();
    return true;
  } catch (e) {
    void logActivity({ tool: "backup", cat: "backup", ok: false, summary: `The locked backup failed: ${e instanceof Error ? e.message.slice(0, 120) : "unknown problem"}` });
    return false;
  }
}
