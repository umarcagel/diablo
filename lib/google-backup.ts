/** Backs up chats, memories and the hand-off pack to the user's Google Drive (folder "Diablo backups"). */
import { logActivity } from "./activity";
import { buildHandoff } from "../shared/handoff";
import { toBase64 } from "../shared/google-api";
import { kv } from "./storage";
import { buildBackup } from "./storage/store";
import { getGoogleConfig, googleCall } from "./google";

const LAST_KEY = "diablo.gbackup.last";
const AUTO_KEY = "diablo.gbackup.auto";

export async function lastBackupAt(): Promise<string | null> {
  try {
    return (await kv.getItem(LAST_KEY)) || null;
  } catch {
    return null;
  }
}

export async function autoBackupOn(): Promise<boolean> {
  try {
    return (await kv.getItem(AUTO_KEY)) === "1";
  } catch {
    return false;
  }
}

export async function setAutoBackup(on: boolean): Promise<void> {
  try {
    if (on) await kv.setItem(AUTO_KEY, "1");
    else await kv.removeItem(AUTO_KEY);
  } catch {
    /* ignore */
  }
}

export type DriveBackupResult = { ok: true; files: number; messages: number } | { ok: false; reason: string };

export async function backupToDrive(): Promise<DriveBackupResult> {
  const r = await backupToDriveInner();
  void logActivity({ tool: "backup", cat: "backup", ok: r.ok, summary: r.ok ? `Backed up to Google Drive (${r.files} files, ${r.messages} messages)` : `The Google Drive backup did not work: ${r.reason}` });
  return r;
}
async function backupToDriveInner(): Promise<DriveBackupResult> {
  if (!(await getGoogleConfig())) return { ok: false, reason: "Google is not connected yet." };
  try {
    const b = await buildBackup(kv);
    const messages = [...b.conversation.archives.flat(), ...b.conversation.messages];
    const pack = buildHandoff({ messages, memories: b.memories, notes: b.notes, tasks: b.tasks });
    const files: [string, string, string][] = [
      ["diablo-backup.json", "application/json", JSON.stringify(b)],
      ["chats.jsonl", "application/x-ndjson", pack.jsonl || "\n"],
      ["chats-index.md", "text/markdown", pack.index],
      ["memory.md", "text/markdown", pack.memory],
      ["README.md", "text/markdown", pack.readme],
    ];
    for (const [name, mime, text] of files) {
      const r = await googleCall("drive.upload", { name, mime, base64: toBase64(text), folder: "Diablo backups", replace: true });
      if (!r.ok) return { ok: false, reason: r.error };
    }
    await kv.setItem(LAST_KEY, new Date().toISOString());
    return { ok: true, files: files.length, messages: pack.messages };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message.slice(0, 120) : "The backup failed." };
  }
}

/** Runs the backup quietly at most once a day when the user switched automatic backups on. */
export async function maybeAutoBackup(): Promise<void> {
  try {
    if (!(await autoBackupOn())) return;
    const last = await lastBackupAt();
    if (last && Date.now() - Date.parse(last) < 10 * 3600 * 1000) return;
    await backupToDrive();
  } catch {
    /* best effort */
  }
}
