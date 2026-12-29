import * as FileSystem from "expo-file-system/legacy";

import { askDue, isNo, isTidyRequest, isYes, KEEP_BACKUPS, mbText, OPEN_FOR_MS, tidyPlan, tidyQuestion, type BackupFile } from "../shared/backup-tidy";
import { logActivity } from "./activity";
import { kv } from "./storage";

const DIR = () => `${FileSystem.documentDirectory}backups/`;
const ASKED = "diablo.tidy.asked.v1";
const OPEN = "diablo.tidy.open.v1";

async function files(): Promise<BackupFile[]> {
  const out: BackupFile[] = [];
  try {
    for (const name of await FileSystem.readDirectoryAsync(DIR())) {
      const i = await FileSystem.getInfoAsync(`${DIR()}${name}`);
      if (i.exists && !i.isDirectory) out.push({ name, size: i.size ?? 0 });
    }
  } catch { /* no backups folder yet */ }
  return out;
}

/** Called when the app opens: once a week, and only when there is something to remove, Diablo asks in the chat. Returns the question or null. */
export async function weeklyTidyAsk(now = Date.now()): Promise<string | null> {
  try {
    if (!askDue(now, Number(await kv.getItem(ASKED)) || 0)) return null;
    const plan = tidyPlan(await files());
    if (!plan.old.length) return null;
    await kv.setItem(ASKED, String(now));
    await kv.setItem(OPEN, String(now));
    void logActivity({ tool: "backup", cat: "backup", summary: `Asked whether to delete all but the latest ${KEEP_BACKUPS} of ${plan.all} Diablo backups` });
    return tidyQuestion(plan);
  } catch {
    return null;
  }
}

async function remove(): Promise<string> {
  const plan = tidyPlan(await files());
  let gone = 0;
  let freed = 0;
  for (const f of plan.old) {
    try {
      await FileSystem.deleteAsync(`${DIR()}${f.name}`, { idempotent: true });
      gone++;
      freed += f.size;
    } catch { /* in use: the next tidy gets it */ }
  }
  await kv.removeItem(OPEN);
  void logActivity({ tool: "backup", cat: "backup", summary: `Deleted ${gone} old Diablo backups on your say-so, keeping the latest ${KEEP_BACKUPS} (${mbText(freed)})` });
  return gone ? `Done. I deleted ${gone} older backup${gone === 1 ? "" : "s"} and kept the latest ${KEEP_BACKUPS}. That freed about ${mbText(freed)}.` : "There was nothing to delete.";
}

/** Answers "clean up my backups" with the question, and a yes or no after it. Returns null when the message is about something else. */
export async function tidyReply(text: string, now = Date.now()): Promise<string | null> {
  try {
    const open = Number(await kv.getItem(OPEN)) || 0;
    if (open && now - open < OPEN_FOR_MS) {
      if (isYes(text)) return await remove();
      if (isNo(text)) {
        await kv.removeItem(OPEN);
        return "Okay, I kept all your backups. I'll ask again in a week.";
      }
    }
    if (isTidyRequest(text)) {
      const plan = tidyPlan(await files());
      if (!plan.old.length) return `You have only ${plan.all} Diablo backup${plan.all === 1 ? "" : "s"}, so there is nothing to remove.`;
      await kv.setItem(OPEN, String(now));
      return tidyQuestion(plan);
    }
  } catch { /* fall through to the normal chat */ }
  return null;
}
