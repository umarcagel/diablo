/** Plain-language formatting for phone status and file results. No React Native here, so it is unit-tested. */

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0 B";
  if (n < 1024) return `${Math.round(n)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : Math.round(v * 10) / 10} ${units[i]}`;
}

export type PhoneStatus = {
  batteryPercent?: number;
  charging?: boolean;
  storageFreeBytes?: number;
  storageTotalBytes?: number;
  wifiOn?: boolean;
  mediaVolumePercent?: number;
  ringVolumePercent?: number;
  alarmVolumePercent?: number;
  brightnessPercent?: number;
  screenTimeoutSeconds?: number;
  doNotDisturbOn?: boolean;
};

export function describeStatus(s: PhoneStatus): string {
  const parts: string[] = [];
  if (s.batteryPercent !== undefined) parts.push(`Battery ${s.batteryPercent}%${s.charging ? " (charging)" : ""}`);
  if (s.storageFreeBytes !== undefined && s.storageTotalBytes) {
    parts.push(`Storage: ${formatBytes(s.storageFreeBytes)} free of ${formatBytes(s.storageTotalBytes)}`);
  }
  if (s.wifiOn !== undefined) parts.push(`Wi-Fi ${s.wifiOn ? "on" : "off"}`);
  if (s.mediaVolumePercent !== undefined) parts.push(`Media volume ${s.mediaVolumePercent}%`);
  if (s.ringVolumePercent !== undefined) parts.push(`Ring volume ${s.ringVolumePercent}%`);
  if (s.brightnessPercent !== undefined) parts.push(`Brightness ${s.brightnessPercent}%`);
  if (s.screenTimeoutSeconds !== undefined) parts.push(`Screen timeout ${s.screenTimeoutSeconds} s`);
  if (s.doNotDisturbOn !== undefined) parts.push(`Do not disturb ${s.doNotDisturbOn ? "on" : "off"}`);
  return parts.join("\n");
}

export type FileEntry = { path: string; name: string; dir: boolean; size: number; modified: number };

export function describeFiles(items: FileEntry[], total?: number): string {
  if (!items.length) return "Nothing found.";
  const lines = items.map((f) => {
    const date = f.modified ? new Date(f.modified).toISOString().slice(0, 10) : "";
    return `${f.dir ? "📁 " : ""}${f.path}${f.dir ? "/" : ` (${formatBytes(f.size)}, ${date})`}`;
  });
  if (total && total > items.length) lines.push(`…and ${total - items.length} more.`);
  return lines.join("\n");
}

/** Plain phrases that map onto settings-screen names. */
export function screenFromWords(words: string): string | null {
  const w = words.toLowerCase();
  const table: [RegExp, string][] = [
    [/wi-?fi|wireless/, "wifi"],
    [/bluetooth/, "bluetooth"],
    [/airplane|flight mode/, "airplane"],
    [/display|screen settings/, "display"],
    [/sound|volume settings/, "sound"],
    [/battery/, "battery"],
    [/storage/, "storage"],
    [/\bapps?\b/, "apps"],
    [/location|gps/, "location"],
    [/mobile data|data roaming/, "mobile_data"],
    [/notification/, "notifications"],
    [/date|time settings/, "date"],
    [/language/, "language"],
  ];
  for (const [re, name] of table) if (re.test(w)) return name;
  return null;
}
