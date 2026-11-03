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

// ---------- file manager helpers (pure, tested) ----------
const EXT_KIND: Record<string, string> = {};
for (const [kind, list] of Object.entries({
  image: "jpg jpeg png gif webp heic bmp",
  video: "mp4 mkv 3gp mov avi webm",
  audio: "mp3 m4a wav ogg aac flac opus",
  document: "pdf doc docx xls xlsx ppt pptx txt odt csv rtf",
  archive: "zip rar 7z tar gz",
  apk: "apk",
})) for (const e of list.split(" ")) EXT_KIND[e] = kind;

export function kindOfName(name: string): string {
  const i = name.lastIndexOf(".");
  return i < 0 ? "other" : (EXT_KIND[name.slice(i + 1).toLowerCase()] ?? "other");
}

const TIDY_FOLDER: Record<string, string> = { image: "Images", video: "Videos", audio: "Audio", document: "Documents", archive: "Archives", apk: "APKs" };
export type TidyMove = { from: string; to: string; name: string; size: number };

/** Plans which loose files in Download go to which subfolder. Folders, hidden files and unknown types stay put. */
export function planTidy(entries: FileEntry[], base = "Download"): TidyMove[] {
  const moves: TidyMove[] = [];
  for (const e of entries) {
    if (e.dir || e.name.startsWith(".")) continue;
    const folder = TIDY_FOLDER[kindOfName(e.name)];
    if (!folder) continue;
    moves.push({ from: e.path, to: `${base}/${folder}`, name: e.name, size: e.size });
  }
  return moves;
}

export function describeTidy(moves: TidyMove[]): string {
  const per = new Map<string, number>();
  for (const m of moves) per.set(m.to, (per.get(m.to) ?? 0) + 1);
  const lines = [...per.entries()].map(([to, n]) => `${n} → ${to.split("/").pop()}`);
  const sample = moves.slice(0, 5).map((m) => `• ${m.name}`);
  return `${moves.length} files will be sorted:\n${lines.join("\n")}\n\nFor example:\n${sample.join("\n")}${moves.length > 5 ? "\n…and more" : ""}`;
}

/** For each group of identical files, keeps the oldest (probably the original) and returns the rest. */
export function duplicatesToRemove(groups: { size: number; files: FileEntry[] }[]): FileEntry[] {
  const out: FileEntry[] = [];
  for (const g of groups) {
    const sorted = [...g.files].sort((a, b) => a.modified - b.modified || a.path.length - b.path.length);
    out.push(...sorted.slice(1));
  }
  return out;
}

/** Loose files in Download that nobody has touched for a while. */
export function oldDownloads(entries: FileEntry[], now: number, days = 90): FileEntry[] {
  const cutoff = now - days * 86400000;
  return entries.filter((e) => !e.dir && !e.name.startsWith(".") && e.modified > 0 && e.modified < cutoff);
}

export function describeRemoval(items: FileEntry[]): string {
  const total = items.reduce((n, f) => n + f.size, 0);
  const list = items.slice(0, 8).map((f) => `• ${f.path} (${formatBytes(f.size)})`);
  return `${items.length} files, ${formatBytes(total)} in all:\n${list.join("\n")}${items.length > 8 ? `\n…and ${items.length - 8} more` : ""}`;
}

export type SpaceReport = {
  categories?: Record<string, { count: number; bytes: number }>;
  largest?: FileEntry[];
};

export function describeSpace(r: SpaceReport, dupBytes: number, dupCount: number, apkBytes: number, apkCount: number): string {
  const cats = Object.entries(r.categories ?? {}).sort((a, b) => b[1].bytes - a[1].bytes);
  const lines = ["What is using your space:", ...cats.map(([k, v]) => `• ${k}: ${formatBytes(v.bytes)} (${v.count} files)`)];
  if (r.largest?.length) lines.push("", "Biggest files:", ...r.largest.slice(0, 6).map((f) => `• ${f.path} (${formatBytes(f.size)})`));
  const tips: string[] = [];
  if (dupCount) tips.push(`${dupCount} duplicate copies you could remove (about ${formatBytes(dupBytes)})`);
  if (apkCount) tips.push(`${apkCount} installer files (APKs), ${formatBytes(apkBytes)}`);
  if (tips.length) lines.push("", "Easy wins:", ...tips.map((t) => `• ${t}`), "Say “remove duplicates” or “remove old installers” and I will show the list first.");
  return lines.join("\n");
}

export type ContentHit = FileEntry & { snippet?: string; label?: string };
export function describeHits(items: ContentHit[]): string {
  if (!items.length) return "Nothing found.";
  return items
    .map((f) => `${f.path}${f.label && f.label !== kindOfName(f.name) ? ` [${f.label}]` : ""}${f.snippet ? `\n   “…${f.snippet}…”` : ""}`)
    .join("\n");
}

export type IndexStatus = { files?: number; read?: number; running?: boolean; phase?: string; lastRun?: number };

export function describeIndex(s: IndexStatus): string {
  if (!s.files) return s.running ? "I am listing your files for the first time. Try again in a minute." : "The file index is empty. Say “update file index” to build it.";
  const pct = Math.round(((s.read ?? 0) / s.files) * 100);
  return `${s.files} files are indexed and ${pct}% have been read inside (documents, PDFs and photos)${s.running ? ". Still working in the background" : ""}.`;
}

const LABEL_WORDS: Record<string, string> = {
  receipt: "receipt", receipts: "receipt", invoice: "invoice", invoices: "invoice", id: "id", ids: "id", cv: "cv", cvs: "cv", resume: "cv", resumes: "cv",
  statement: "statement", statements: "statement", ticket: "ticket", tickets: "ticket", screenshot: "screenshot", screenshots: "screenshot", installer: "installer", installers: "installer",
};
export function labelFromWord(w: string): string | null {
  return LABEL_WORDS[w.toLowerCase()] ?? null;
}
