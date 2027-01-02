/**
 * Diablo's memory file: everything Diablo has learned and stored on a device, gathered into one text that is then locked
 * with a password. Pure logic (what goes in, how it is merged back), unit tested.
 */
export const MEMORY_FORMAT = "diablo-memory";

/** What is kept. Device-bound things (Google sign-in, app lock, pending queues, alarm schedules) are left out on purpose. */
export const MEMORY_KEYS: readonly string[] = [
  "diablo.brain.facts.v1", "diablo.brain.study.v1", "diablo.brain.on.v1", "diablo.personal.v1",
  "diablo.habits.events.v1", "diablo.usage.v1", "diablo.predict.v1", "diablo.share.v1", "diablo.intentphrases.v1", "diablo.intent.stats.v1", "diablo.intent.blocked.v1", "diablo.act2.all", "diablo.habits.offered.v1", "diablo.routines.v1", "diablo.routines.offered.v1",
  "diablo.shortcuts.v1", "diablo.shortcuts.on.v1", "diablo.lessons.v1", "diablo.phrasegaps.v1", "diablo.phrasestats.v1",
  "diablo.ideas.v1", "diablo.selfreview.findings.v1", "diablo.memories.v1", "diablo.notes.v1", "diablo.notebooks.v1", "diablo.notehist.v1", "diablo.notes.prefs.v1",
  "diablo.tasks.v1", "diablo.conversation.v1", "diablo.chats.index.v1", "diablo.favorites.v1", "diablo.settings.v1", "diablo.deviceNames",
  "diablo.alarm.style.v1", "diablo.alarm.flavors.v1", "diablo.alarm.briefing.v1", "diablo.suggest.on.v1", "diablo.devnotes.on", "diablo.shots.on",
  "diablo.meter.history.v1",
];

/** Older chat messages live in numbered archive chunks; the locked backup carries all of them. */
export const ARCHIVE_INDEX = "diablo.archive.v1.index";
export const isArchiveKey = (k: string): boolean => k === ARCHIVE_INDEX || /^diablo\.archive\.v1\.\d{1,6}$/.test(k);

export type MemoryFile = { format: typeof MEMORY_FORMAT; v: 1; at: string; from: string; keys: Record<string, string> };

export function buildMemory(values: Record<string, string | null>, from: string, now: Date = new Date()): MemoryFile {
  const keys: Record<string, string> = {};
  for (const k of [...MEMORY_KEYS, ...Object.keys(values).filter(isArchiveKey)]) { const v = values[k]; if (typeof v === "string" && v.length) keys[k] = v; }
  return { format: MEMORY_FORMAT, v: 1, at: now.toISOString(), from: String(from || "this device").slice(0, 60), keys };
}

export function parseMemory(text: string): MemoryFile | null {
  try {
    const o = JSON.parse(text) as MemoryFile;
    if (!o || o.format !== MEMORY_FORMAT || o.v !== 1 || typeof o.keys !== "object" || !o.keys) return null;
    const keys: Record<string, string> = {};
    for (const [k, v] of Object.entries(o.keys)) if ((MEMORY_KEYS.includes(k) || isArchiveKey(k)) && typeof v === "string") keys[k] = v;
    return { ...o, keys };
  } catch { return null; }
}

const asList = (s: string | null | undefined): Array<{ id?: string }> | null => { try { const v = JSON.parse(String(s ?? "")) as unknown; return Array.isArray(v) ? (v as Array<{ id?: string }>) : null; } catch { return null; } };

/** What to store for one key when restoring: the file's value if there is nothing here, lists are joined by id, other values here are kept. */
export function mergeKey(local: string | null, incoming: string): string {
  if (local === null || local === "" || local === "[]" || local === "{}") return incoming;
  const a = asList(local); const b = asList(incoming);
  if (a && b && (a.length === 0 || a.every((x) => x && typeof x.id === "string")) && b.every((x) => x && typeof x.id === "string")) {
    const have = new Set(a.map((x) => x.id));
    return JSON.stringify([...a, ...b.filter((x) => !have.has(x.id))]);
  }
  return local;
}

export const todayName = (now: Date = new Date()): string => `Diablo memory backup ${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}.dmem`;
/** Name of one backup copy: the date and the time, so two backups on one day never replace each other. */
export const stampName = (now: Date = new Date()): string => `Diablo memory backup ${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}.dmem`;
export const isBackupName = (n: string): boolean => /^Diablo memory backup \d{4}-\d{2}-\d{2}( \d{4})?\.dmem$/.test(n);
/** How long to wait between automatic backups: about twice a day when other devices are paired, once a day otherwise. */
export const backupGapMs = (targets: number): number => (targets > 0 ? 10 : 20) * 3600_000;
