/** Plain-language formatting for the Device Guardian (phases 1 and 2). Pure and unit tested. */
import { formatBytes } from "./phone-format";

export type ScanApp = { pkg: string; name: string; score: number; level: "low" | "medium" | "high"; reasons: string[]; installer?: string; installed?: number; updated?: number };
export type ScanResult = { apps: ScanApp[]; scanned?: number; high?: number; medium?: number };

const LEVEL_WORD: Record<string, string> = { high: "HIGH", medium: "medium", low: "low" };

export function describeApp(a: ScanApp): string {
  const store = a.installer ? `installed by ${a.installer}` : "not installed from an app store";
  const why = a.reasons.length ? a.reasons.map((r) => `   - ${r}`).join("\n") : "   - Nothing unusual found";
  return `${a.name}: ${LEVEL_WORD[a.level] ?? a.level} risk (${a.score}/100), ${store}\n${why}`;
}

export function describeScan(r: ScanResult): string {
  const top = r.apps.filter((a) => a.score >= 25).slice(0, 8);
  const head = `Checked ${r.scanned ?? r.apps.length} apps you installed: ${r.high ?? 0} high risk, ${r.medium ?? 0} medium.`;
  if (!top.length) return `${head}\nNothing stood out. These scores are only hints based on permissions, not a verdict.`;
  return `${head}\n\n${top.map(describeApp).join("\n\n")}\n\nThese scores are hints based on what apps can do, not proof of anything bad. Many safe apps (banking, VPN, password and screen-reader apps) look risky for good reasons.`;
}

export type WatchResult = { accessibility: { pkg: string; name: string }[]; admins: { pkg: string; name: string }[]; listeners: { pkg: string; name: string }[] };

export function describeWatch(w: WatchResult): string {
  const part = (title: string, list: { name: string }[], none: string) => `${title}: ${list.length ? list.map((a) => a.name).join(", ") : none}`;
  return [
    part("Accessibility services on", w.accessibility, "none"),
    part("Device administrators", w.admins, "none"),
    part("Apps that can read your notifications", w.listeners, "none"),
  ].join("\n");
}

export type Health = {
  memTotalMb?: number; memAvailMb?: number; memLow?: boolean; swapTotalMb?: number; swapFreeMb?: number;
  batteryPercent?: number; charging?: boolean; batteryTempC?: number; batteryHealth?: string; batteryCycles?: number;
  powerSave?: boolean; thermal?: string; storageFreeMb?: number; storageTotalMb?: number; uptimeHours?: number;
};

export function describeHealth(h: Health): string {
  const lines: string[] = [];
  if (h.memTotalMb) lines.push(`Memory: ${h.memAvailMb} MB free of ${h.memTotalMb} MB${h.memLow ? " (low: Android is closing apps)" : ""}`);
  if (h.swapTotalMb) lines.push(`Swap: ${h.swapFreeMb} MB free of ${h.swapTotalMb} MB`);
  if (h.batteryPercent !== undefined) lines.push(`Battery: ${h.batteryPercent}%${h.charging ? " (charging)" : ""}, ${h.batteryTempC}°C, health ${h.batteryHealth ?? "unknown"}${h.batteryCycles ? `, ${h.batteryCycles} charge cycles` : ""}`);
  if (h.thermal) lines.push(`Heat level: ${h.thermal}${h.thermal === "none" || h.thermal === "light" ? "" : " (the phone is running hot)"}`);
  if (h.powerSave) lines.push("Battery saver is on");
  if (h.storageTotalMb) lines.push(`Storage: ${formatBytes((h.storageFreeMb ?? 0) * 1048576)} free of ${formatBytes(h.storageTotalMb * 1048576)}`);
  if (h.uptimeHours !== undefined) lines.push(`Last restarted ${h.uptimeHours < 1 ? "less than an hour" : `${Math.round(h.uptimeHours)} hours`} ago`);
  return lines.join("\n");
}

export function describeHeavy(apps: { name: string; minutes: number }[], days: number): string {
  if (!apps.length) return "No screen time was recorded yet.";
  const fmt = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
  return `Most used apps over the last ${days === 1 ? "24 hours" : `${days} days`} (screen time):\n${apps.slice(0, 10).map((a, i) => `${i + 1}. ${a.name}: ${fmt(a.minutes)}`).join("\n")}`;
}

export function describeStorageApps(apps: { name: string; totalMb: number; cacheMb: number }[], cacheTotalMb: number): string {
  if (!apps.length) return "No large apps found.";
  const lines = apps.slice(0, 10).map((a, i) => `${i + 1}. ${a.name}: ${formatBytes(a.totalMb * 1048576)} (cache ${formatBytes(a.cacheMb * 1048576)})`);
  return `Biggest apps by storage:\n${lines.join("\n")}\n\nAll app caches together: ${formatBytes(cacheTotalMb * 1048576)}. Clearing a cache is safe, but you do it in Android's App info screen.`;
}

export type HistoryRow = { ts: number; battery: number; charging: boolean; tempC: number; memAvailMb: number; storageFreeMb: number; thermal: number };

export function describeHistory(rows: HistoryRow[]): string {
  if (rows.length < 2) return "Not enough history yet. Switch on the Guardian's background watch and check again tomorrow.";
  const temps = rows.map((r) => r.tempC).filter((t) => t > 0);
  const mem = rows.map((r) => r.memAvailMb);
  const avg = (a: number[]) => a.reduce((n, v) => n + v, 0) / (a.length || 1);
  const first = rows[0];
  const last = rows[rows.length - 1];
  const days = Math.max(1, Math.round((last.ts - first.ts) / 86400000));
  const lines = [`Over the last ${days} day${days === 1 ? "" : "s"} (${rows.length} readings):`];
  if (temps.length) lines.push(`Battery temperature: average ${avg(temps).toFixed(1)}°C, highest ${Math.max(...temps).toFixed(1)}°C`);
  lines.push(`Free memory: average ${Math.round(avg(mem))} MB, lowest ${Math.min(...mem)} MB`);
  const drop = first.storageFreeMb - last.storageFreeMb;
  lines.push(`Free storage: ${formatBytes(last.storageFreeMb * 1048576)} now, ${drop > 0 ? `down ${formatBytes(drop * 1048576)}` : `up ${formatBytes(-drop * 1048576)}`} since the first reading`);
  const hot = rows.filter((r) => r.thermal >= 2).length;
  if (hot) lines.push(`The phone ran hot in ${hot} of ${rows.length} readings`);
  return lines.join("\n");
}

// ---------------- phases 3 and 4 ----------------
export type DataApp = { name: string; wifiMb: number; mobileMb: number };
export function describeData(apps: DataApp[], days: number, mobileTotal = 0, wifiTotal = 0): string {
  if (!apps.length) return "No data use was recorded for that period. Some phones do not share per-app data figures.";
  const f = (mb: number) => formatBytes(mb * 1048576);
  const lines = apps.slice(0, 10).map((a, i) => `${i + 1}. ${a.name}: ${f(a.wifiMb + a.mobileMb)} (Wi-Fi ${f(a.wifiMb)}, mobile ${f(a.mobileMb)})`);
  return `Data used over the last ${days === 1 ? "24 hours" : `${days} days`}:\n${lines.join("\n")}\n\nTotal: Wi-Fi ${f(wifiTotal)}, mobile ${f(mobileTotal)}.`;
}

export type NotifApp = { name: string; count: number; perDay: number; spammy: boolean };
export function describeNotifications(apps: NotifApp[], days: number, listening: boolean): string {
  if (!listening) return "Notification counting is off. Switch on Notification access for Diablo AI so I can count them (I never read what they say).";
  if (!apps.length) return "No notifications counted yet. Counting starts when access is switched on, so check again later.";
  const lines = apps.slice(0, 10).map((a, i) => `${i + 1}. ${a.name}: ${a.count} (about ${Math.round(a.perDay)} a day)${a.spammy ? " - very chatty" : ""}`);
  return `Notifications over the last ${days === 1 ? "24 hours" : `${days} days`}:\n${lines.join("\n")}\n\nOnly counts are kept, never what a notification says. To quiet an app, open its App info screen and switch its notifications off.`;
}

export type DnsReport = { hosts: { host: string; count: number; blocked: number; app: string }[]; apps: { name: string; hosts: number; lookups: number }[]; lookups: number; blocked: number; running: boolean; blocking: boolean };
export function describeDns(r: DnsReport): string {
  const state = r.running ? `Network monitor is on${r.blocking ? " and blocking known trackers" : ""}.` : "Network monitor is off.";
  if (!r.lookups) return `${state} Nothing recorded yet.`;
  const lines = [state, `${r.lookups} look-ups in the last day${r.blocked ? `, ${r.blocked} blocked` : ""}.`, "", "Most contacted sites:"];
  r.hosts.slice(0, 8).forEach((h, i) => lines.push(`${i + 1}. ${h.host} (${h.count}${h.blocked ? `, blocked` : ""}${h.app ? `, ${h.app}` : ""})`));
  if (r.apps.length) { lines.push("", "Apps seen:"); r.apps.slice(0, 5).forEach((a) => lines.push(`- ${a.name}: ${a.hosts} sites, ${a.lookups} look-ups`)); }
  lines.push("", "This shows site names only. Android often hides which app asked, so the app may be blank. Apps that use private DNS or direct addresses are not seen.");
  return lines.join("\n");
}

export type Routine = { type: string; value: number };
const ROUTINE_TEXT: Record<string, (v: number) => string> = {
  battery_below: (v) => `battery below ${v}% and not charging`,
  storage_below: (v) => `free storage below ${v}%`,
  memory_below: (v) => `free memory below ${v} MB`,
  temp_above: (v) => `battery hotter than ${v}°C`,
};
export function describeRoutines(list: Routine[]): string {
  if (!list.length) return "You have no routines. Try “alert me when battery is below 20”.";
  return `Your routines (each alerts you at most twice a day and shows your top 3 apps by screen time):\n${list.map((r) => `- When ${ROUTINE_TEXT[r.type]?.(r.value) ?? r.type}`).join("\n")}`;
}
