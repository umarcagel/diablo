/** Executes the Device Guardian tools (phases 1 and 2). Everything is read on the phone; nothing is sent anywhere. */
import {
  describeApp,
  describeHealth,
  describeHeavy,
  describeHistory,
  describeScan,
  describeStorageApps,
  describeWatch,
  type Health,
  type HistoryRow,
  type ScanApp,
  type ScanResult,
  type WatchResult,
} from "../shared/guardian";
import { nativeBool, nativeJson, nativeVoid } from "./phone-control";

export type GuardianOutcome = { ok: boolean; summary: string; result?: Record<string, unknown>; error?: string };
type Args = Record<string, string | number | boolean>;
type Confirm = (message: string) => Promise<boolean>;

const fail = (e: string): GuardianOutcome => ({ ok: false, error: e, summary: e });

async function needUsage(confirm: Confirm): Promise<GuardianOutcome> {
  const yes = await confirm("To see screen time and storage per app, Android needs you to switch on “Usage access” for Diablo AI. Open that screen now?");
  if (yes) {
    try {
      nativeVoid("openUsageAccess");
    } catch {
      /* the screen may be missing on this phone */
    }
  }
  return { ok: false, error: "A one-time Android permission (Usage access) is needed first. The user was shown the screen; ask them to try again after switching it on.", summary: yes ? "Opened Usage access: switch it on, then ask me again" : "Usage access not granted yet" };
}

export async function runGuardianTool(name: string, a: Args, confirm: Confirm): Promise<GuardianOutcome> {
  switch (name) {
    case "guardian_scan_apps": {
      const r = nativeJson("guardianScan", 15);
      if (!r.ok) return fail(r.error ?? "The scan failed.");
      const data = r.data as unknown as ScanResult;
      return { ok: true, summary: `Scanned ${data.scanned ?? 0} apps: ${data.high ?? 0} high, ${data.medium ?? 0} medium risk`, result: { ...data, text: describeScan(data) } };
    }
    case "guardian_check_app": {
      const r = nativeJson("guardianCheckApp", String(a.app));
      if (!r.ok) return fail(r.error ?? "That app could not be checked.");
      const apps = ((r.data as { apps?: ScanApp[] }).apps ?? []) as ScanApp[];
      return { ok: true, summary: `Checked ${apps[0]?.name ?? "the app"}`, result: { apps, text: apps.map(describeApp).join("\n\n") } };
    }
    case "guardian_watch_status": {
      const r = nativeJson("guardianWatch");
      if (!r.ok) return fail(r.error ?? "Could not read it.");
      return { ok: true, summary: "Read accessibility, admin and notification access", result: { text: describeWatch(r.data as unknown as WatchResult) } };
    }
    case "guardian_phone_health": {
      const r = nativeJson("guardianHealth");
      if (!r.ok) return fail(r.error ?? "Could not read it.");
      const text = describeHealth(r.data as Health);
      return { ok: true, summary: text.split("\n")[0] || "Phone health", result: { ...r.data, text } };
    }
    case "guardian_heavy_apps": {
      const days = Number(a.days ?? 1);
      if (!nativeBool("hasUsageAccess")) return needUsage(confirm);
      const r = nativeJson("guardianHeavy", days);
      if (!r.ok) return r.needs === "usage_access" ? needUsage(confirm) : fail(r.error ?? "Could not read screen time.");
      const apps = ((r.data as { apps?: { name: string; minutes: number }[] }).apps ?? []);
      return { ok: true, summary: `Ranked ${apps.length} apps by screen time`, result: { apps, text: describeHeavy(apps, days) } };
    }
    case "guardian_storage_apps": {
      if (!nativeBool("hasUsageAccess")) return needUsage(confirm);
      const r = nativeJson("guardianStorage", 15);
      if (!r.ok) return r.needs === "usage_access" ? needUsage(confirm) : fail(r.error ?? "Could not read storage use.");
      const d = r.data as { apps?: { name: string; totalMb: number; cacheMb: number }[]; cacheTotalMb?: number };
      return { ok: true, summary: `Ranked ${d.apps?.length ?? 0} apps by storage`, result: { text: describeStorageApps(d.apps ?? [], d.cacheTotalMb ?? 0) } };
    }
    case "guardian_history": {
      const r = nativeJson("guardianHistory", Number(a.days ?? 7));
      if (!r.ok) return fail(r.error ?? "Could not read the history.");
      const rows = ((r.data as { rows?: HistoryRow[] }).rows ?? []);
      return { ok: true, summary: `${rows.length} saved readings`, result: { text: describeHistory(rows) } };
    }
    case "guardian_setup": {
      if (a.action === "usage_access") {
        if (!(await confirm("Open Android's Usage access screen so you can switch it on for Diablo AI?"))) return fail("You chose not to open it");
        nativeVoid("openUsageAccess");
        return { ok: true, summary: "Opened the Usage access screen", result: { opened: true } };
      }
      if (a.action === "stop") {
        if (!(await confirm("Switch the Device Guardian's background watch off?"))) return fail("You chose not to change it");
        nativeJson("guardianStop");
        return { ok: true, summary: "Guardian background watch is off", result: { monitoring: false } };
      }
      if (!(await confirm("Switch the Device Guardian's background watch on? Every 6 hours it saves a phone-health reading and checks for new accessibility or admin access, and it scores newly installed apps and alerts you if one looks risky. Nothing leaves your phone."))) return fail("You chose not to switch it on");
      nativeJson("guardianStart");
      return { ok: true, summary: "Guardian background watch is on", result: { monitoring: true } };
    }
    default: {
      const q = String(a.app);
      const found = nativeJson("guardianCheckApp", q);
      const app = found.ok ? ((found.data as { apps?: ScanApp[] }).apps ?? [])[0] : undefined;
      if (!app) return fail(`No installed app matches “${q}”.`);
      if (!(await confirm(`Open Android's App info screen for ${app.name}? There you can review permissions, clear its cache, stop it or uninstall it yourself.`))) return fail("You chose not to open it");
      return nativeBool("openAppSettings", app.pkg) ? { ok: true, summary: `Opened App info for ${app.name}`, result: { opened: app.name } } : fail("Could not open that screen.");
    }
  }
}
