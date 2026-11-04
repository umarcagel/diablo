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
