/** Pure helpers for the Proactive (Scout) screen and its settings. */
export const SCOUT_CATEGORIES = [
  { id: "deadlines", label: "Dates and deadlines", hint: "Due dates, appointments and expiries found in screenshots, documents and notes." },
  { id: "money", label: "Bills and money", hint: "Amounts you may owe, found in screenshots and documents." },
  { id: "cleanup", label: "Clean-up and space", hint: "Low storage, old installers, deleted items about to be cleared." },
  { id: "apps", label: "Unusual apps", hint: "Apps that ask for powerful permissions." },
  { id: "unfinished", label: "Unfinished things", hint: "Notes and tasks that were left half done." },
] as const;

export type ScoutCategoryId = (typeof SCOUT_CATEGORIES)[number]["id"];

export type ScoutConfig = {
  enabled: boolean;
  quietStart: number;
  quietEnd: number;
  speak: boolean;
  briefingHour: number;
  digest: boolean;
  evening: boolean;
  cats: Record<ScoutCategoryId, boolean>;
};

export type ScoutFinding = { id: string; cat: ScoutCategoryId; title: string; text: string; path?: string; ts?: number };

/** "22:00" style label for an hour 0-23, in 12-hour words the person uses ("10 pm"). */
export function hourLabel(h: number): string {
  const n = ((Math.trunc(h) % 24) + 24) % 24;
  const ap = n >= 12 ? "pm" : "am";
  const x = n % 12 === 0 ? 12 : n % 12;
  return `${x} ${ap}`;
}

/** True when `hour` falls inside the quiet window (which may wrap past midnight). */
export function inQuietHours(hour: number, start: number, end: number): boolean {
  if (start === end) return false;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

/** Findings the Inbox should hear about: dates and money that point at a file. */
export function inboxWorthy(f: ScoutFinding): boolean {
  return (f.cat === "deadlines" || f.cat === "money") && Boolean(f.path) && f.text.trim().length > 10;
}

export function parseConfig(raw: unknown): ScoutConfig {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const hr = (x: unknown, d: number) => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 23 ? x : d);
  const c = (o.cats && typeof o.cats === "object" ? o.cats : {}) as Record<string, unknown>;
  const cats = {} as Record<ScoutCategoryId, boolean>;
  for (const k of SCOUT_CATEGORIES) cats[k.id] = c[k.id] !== false;
  return { enabled: o.enabled === true, quietStart: hr(o.quietStart, 22), quietEnd: hr(o.quietEnd, 7), speak: o.speak !== false, briefingHour: hr(o.briefingHour, 11), digest: o.digest === true, evening: o.evening !== false, cats };
}

/** The small task list the background check can see: open tasks only, title + due day + when it was made. */
export type ScoutTask = { title: string; due: string; created: number };
export function tasksForScout(tasks: { title: string; done: boolean; dropped?: boolean; dueDate?: string; createdAt: string }[]): ScoutTask[] {
  return tasks
    .filter((t) => !t.done && !t.dropped && t.title.trim().length > 1)
    .slice(0, 100)
    .map((t) => ({ title: t.title.trim().slice(0, 100), due: /^\d{4}-\d{2}-\d{2}$/.test(t.dueDate ?? "") ? (t.dueDate as string) : "", created: Date.parse(t.createdAt) || 0 }));
}
