/** Executes the Device Guardian tools (phases 1 to 4). Everything is read on the phone; nothing is sent anywhere. */
import { daysRecorded, describeAnomalies, detectAnomalies, type SeriesBundle } from "../shared/baseline";
import {
  describeApp,
  describeData,
  describeDns,
  describeNotifications,
  describeRoutines,
  type DataApp,
  type DnsReport,
  type NotifApp,
  type Routine,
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

async function needNotif(confirm: Confirm): Promise<GuardianOutcome> {
  const yes = await confirm("To count notifications, Android needs you to switch on “Notification access” for Diablo AI. Diablo only counts them per app and never reads what they say. Open that screen now? (If the switch is greyed out: Settings > Apps > Diablo AI > ⋮ > Allow restricted settings.)");
  if (yes) {
    try {
      nativeVoid("openNotificationAccess");
    } catch {
      /* the screen may be missing */
    }
  }
  return { ok: false, error: "A one-time Android permission (Notification access) is needed first. The user was shown the screen; ask them to try again after switching it on.", summary: yes ? "Opened Notification access: switch it on, then ask me again" : "Notification access not granted yet" };
}

const safe = async <T,>(f: () => Promise<T> | T): Promise<T | undefined> => {
  try {
    return await f();
  } catch {
    return undefined;
  }
};

async function report(): Promise<GuardianOutcome> {
  const parts: string[] = [];
  const hasUsage = nativeBool("hasUsageAccess");
  const sec = (title: string, body: string | undefined) => parts.push(`## ${title}\n${body ?? "Could not be read."}`);
  const scan = nativeJson("guardianScan", 15);
  if (scan.ok) {
    const d = scan.data as unknown as ScanResult;
    const top = d.apps.filter((x) => x.score >= 25).slice(0, 3);
    sec("App safety", `${d.scanned ?? 0} apps checked, ${d.high ?? 0} high risk, ${d.medium ?? 0} medium.${top.length ? "\n" + top.map((x) => `- ${x.name} (${x.score}/100): ${x.reasons.slice(0, 2).join("; ")}`).join("\n") : ""}`);
  } else sec("App safety", undefined);
  const w = nativeJson("guardianWatch");
  sec("Special access", w.ok ? describeWatch(w.data as unknown as WatchResult) : undefined);
  const h = nativeJson("guardianHealth");
  sec("Phone health", h.ok ? describeHealth(h.data as Health) : undefined);
  if (hasUsage) {
    const hv = nativeJson("guardianHeavy", 1);
    sec("Screen time today", hv.ok ? describeHeavy(((hv.data as { apps?: { name: string; minutes: number }[] }).apps ?? []).slice(0, 3), 1) : undefined);
    const st = nativeJson("guardianStorage", 3);
    if (st.ok) { const d = st.data as { apps?: { name: string; totalMb: number; cacheMb: number }[]; cacheTotalMb?: number }; sec("Biggest apps", describeStorageApps((d.apps ?? []).slice(0, 3), d.cacheTotalMb ?? 0)); }
    const du = nativeJson("guardianData", 7);
    if (du.ok) { const d = du.data as { apps?: DataApp[]; totalWifiMb?: number; totalMobileMb?: number }; sec("Data use (7 days)", describeData((d.apps ?? []).slice(0, 3), 7, d.totalMobileMb ?? 0, d.totalWifiMb ?? 0)); }
  } else sec("Usage", "Switch on Usage access to include screen time, storage and data use.");
  if (nativeBool("hasNotificationAccess")) {
    const n = nativeJson("guardianNotifications", 1);
    if (n.ok) { const d = n.data as { apps?: NotifApp[] }; sec("Notifications today", describeNotifications((d.apps ?? []).slice(0, 3), 1, true)); }
  }
  if (nativeBool("guardianVpnRunning")) {
    const d = nativeJson("guardianDns", 1);
    if (d.ok) sec("Network monitor", describeDns(d.data as unknown as DnsReport));
  }
  const sr = nativeJson("guardianSeries", 14);
  if (sr.ok) { const b = sr.data as unknown as SeriesBundle; sec("Unusual today", describeAnomalies(detectAnomalies(b), daysRecorded(b))); }
  const rt = nativeJson("guardianRoutines");
  if (rt.ok) sec("Routines", describeRoutines(Array.isArray(rt.data) ? (rt.data as unknown as Routine[]) : []));
  const text = parts.join("\n\n");
  return { ok: true, summary: "Built a phone report", result: { text } };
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
    case "guardian_data_usage": {
      const days = Number(a.days ?? 7);
      if (!nativeBool("hasUsageAccess")) return needUsage(confirm);
      const r = nativeJson("guardianData", days);
      if (!r.ok) return r.needs === "usage_access" ? needUsage(confirm) : fail(r.error ?? "Could not read data use.");
      const d = r.data as { apps?: DataApp[]; totalWifiMb?: number; totalMobileMb?: number };
      return { ok: true, summary: `Ranked ${d.apps?.length ?? 0} apps by data`, result: { text: describeData(d.apps ?? [], days, d.totalMobileMb ?? 0, d.totalWifiMb ?? 0) } };
    }
    case "guardian_notifications": {
      const days = Number(a.days ?? 1);
      if (!nativeBool("hasNotificationAccess")) return needNotif(confirm);
      const r = nativeJson("guardianNotifications", days);
      if (!r.ok) return fail(r.error ?? "Could not read the counts.");
      const d = r.data as { apps?: NotifApp[]; listening?: boolean };
      return { ok: true, summary: `Counted notifications for ${d.apps?.length ?? 0} apps`, result: { text: describeNotifications(d.apps ?? [], days, d.listening !== false) } };
    }
    case "guardian_vpn": {
      const act = String(a.action);
      if (act === "status") {
        const r = nativeJson("guardianDns", 1);
        if (!r.ok) return fail(r.error ?? "Could not read it.");
        return { ok: true, summary: nativeBool("guardianVpnRunning") ? "Network monitor is on" : "Network monitor is off", result: { text: describeDns(r.data as unknown as DnsReport) } };
      }
      if (act === "start") {
        if (!(await confirm("Switch on the network monitor? It is a local, DNS-only VPN: Android will show a VPN key icon and ask you to allow it. It records which site names apps look up, nothing else, and normal traffic does not pass through Diablo."))) return fail("You chose not to switch it on");
        nativeJson("guardianVpnStart");
        return { ok: true, summary: "Asked Android to start the network monitor: allow the VPN prompt if it appears", result: { started: true } };
      }
      if (act === "stop") {
        if (!(await confirm("Switch the network monitor off?"))) return fail("You chose not to change it");
        nativeVoid("guardianVpnStop");
        return { ok: true, summary: "Network monitor is off", result: { running: false } };
      }
      const on = act === "block_on";
      if (!(await confirm(on ? "Block known advertising and tracking sites while the network monitor runs? A few apps may show fewer ads or fail to load some content. You can switch it off any time. Takes effect next time the monitor starts." : "Stop blocking tracking sites? Takes effect next time the monitor starts."))) return fail("You chose not to change it");
      nativeVoid("guardianSetBlocking", on);
      return { ok: true, summary: on ? "Tracker blocking is on (restart the monitor to apply)" : "Tracker blocking is off (restart the monitor to apply)", result: { blocking: on } };
    }
    case "guardian_anomalies": {
      const r = nativeJson("guardianSeries", 14);
      if (!r.ok) return fail(r.error ?? "Could not read the history.");
      const b = r.data as unknown as SeriesBundle;
      const list = detectAnomalies(b);
      return { ok: true, summary: list.length ? `${list.length} unusual` : "Nothing unusual", result: { text: describeAnomalies(list, daysRecorded(b)) } };
    }
    case "guardian_routines_list": {
      const r = nativeJson("guardianRoutines");
      if (!r.ok) return fail(r.error ?? "Could not read them.");
      const list = Array.isArray(r.data) ? (r.data as unknown as Routine[]) : [];
      return { ok: true, summary: `${list.length} routines`, result: { text: describeRoutines(list) } };
    }
    case "guardian_routine_set": {
      const enabled = a.enabled !== false;
      if (!(await confirm(enabled ? `Add the routine “${String(a.type).replace("_", " ")} ${a.value}”? Diablo will alert you (at most twice a day) and list your top 3 apps by screen time. It needs the background watch to be on.` : `Remove the routine “${String(a.type).replace("_", " ")}”?`))) return fail("You chose not to change it");
      const r = nativeJson("guardianSetRoutine", String(a.type), Number(a.value), enabled);
      if (!r.ok) return fail(r.error ?? "That routine was not saved.");
      if (enabled && !nativeBool("guardianMonitoring")) nativeJson("guardianStart");
      return { ok: true, summary: enabled ? "Routine saved" : "Routine removed", result: { saved: true } };
    }
    case "guardian_device_report":
      return (await safe(report)) ?? fail("The report could not be built.");
    case "guardian_setup": {
      if (a.action === "notification_access") {
        if (!(await confirm("Open Android's Notification access screen so you can switch it on for Diablo AI? Diablo only counts notifications, it never reads them."))) return fail("You chose not to open it");
        nativeVoid("openNotificationAccess");
        return { ok: true, summary: "Opened the Notification access screen", result: { opened: true } };
      }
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
      if (!(await confirm("Switch the Device Guardian's background watch on? Every hour it saves a phone-health reading and checks for new accessibility or admin access, and it scores newly installed apps and alerts you if one looks risky. Nothing leaves your phone."))) return fail("You chose not to switch it on");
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
