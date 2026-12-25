/** The background backup run: what happens each time Android wakes Diablo's backup job (twice a day), app open or closed. */
import { Platform } from "react-native";

import { logActivity } from "./activity";
import { callAsync } from "./files-api";
import { maybeAutoBackup } from "./google-backup";
import { runAutoBackup } from "./memory-box";
import { weeklySelfTest } from "./selftest";
import { drainNativeLog } from "./native-log";

/** Asks Android to keep the twice-a-day backup job waiting. Safe on every start. */
export async function ensureBackgroundBackup(): Promise<void> {
  if (Platform.OS !== "android") return;
  try { await callAsync("backupEnsure"); } catch { /* older build: the backup still runs when the app is open */ }
}

export async function runBackgroundBackup(): Promise<void> {
  try {
    const made = await runAutoBackup(false);
    // Chats and notes (small) also go to Google Drive over whatever connection there is, when Drive backup is on.
    try { await maybeAutoBackup(); } catch { /* maybeAutoBackup logs its own result */ }
    if (!made) void logActivity({ tool: "backup", cat: "backup", summary: "Background backup check: nothing was due yet, or automatic backup is not set up." });
  } catch (e) {
    void logActivity({ tool: "backup", cat: "backup", ok: false, summary: `The background backup failed: ${e instanceof Error ? e.message.slice(0, 120) : "unknown problem"}` });
  }
  // The daily self-test also runs here, with the app closed. Checks that need the screen simply report what they could not do. It speaks up (a notification-free log line) only on failure.
  try { await weeklySelfTest(() => undefined); } catch { /* the self-test logs its own failures */ }
  await drainNativeLog();
}
