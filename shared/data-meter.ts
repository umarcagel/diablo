/**
 * Data meter, pure logic: totals over days, plan period, averages, plain-words answers and the voice questions.
 * The numbers come from the phone's native counters (modules/diablo-link Meter.kt) as one record per day:
 * [wifi received, wifi sent, mobile received, mobile sent].
 */
export type Day = [number, number, number, number];
export type Days = Record<string, Day>;
export type Totals = { wifiDown: number; wifiUp: number; mobileDown: number; mobileUp: number; wifi: number; mobile: number; all: number; down: number; up: number };
export type Plan = { limit: number; period: "month" | "week" | "day"; day: number; count: "mobile" | "all" };

export const ymd = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (d: Date, n: number): Date => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
const at0 = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Reads what the phone sent. Bad entries are ignored. */
export function parseDays(raw: unknown): Days {
  const out: Days = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !Array.isArray(v) || v.length < 4) continue;
    const n = v.slice(0, 4).map((x) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0));
    out[k] = [n[0], n[1], n[2], n[3]];
  }
  return out;
}

export const zero = (): Totals => ({ wifiDown: 0, wifiUp: 0, mobileDown: 0, mobileUp: 0, wifi: 0, mobile: 0, all: 0, down: 0, up: 0 });
function addDay(t: Totals, d: Day): void {
  t.wifiDown += d[0]; t.wifiUp += d[1]; t.mobileDown += d[2]; t.mobileUp += d[3];
  t.wifi = t.wifiDown + t.wifiUp; t.mobile = t.mobileDown + t.mobileUp; t.all = t.wifi + t.mobile; t.down = t.wifiDown + t.mobileDown; t.up = t.wifiUp + t.mobileUp;
}

/** Totals from `from` to `to`, both days included. */
export function between(days: Days, from: Date, to: Date): Totals {
  const t = zero();
  for (let d = at0(from); d <= at0(to); d = addDays(d, 1)) { const v = days[ymd(d)]; if (v) addDay(t, v); }
  return t;
}
/** The last n days including today. */
export const lastDays = (days: Days, n: number, now: Date): Totals => between(days, addDays(now, -(n - 1)), now);

/** How many days of records there are among the last n (a new install has few). */
export const daysWithData = (days: Days, n: number, now: Date): number => { let c = 0; for (let i = 0; i < n; i++) if (days[ymd(addDays(now, -i))]) c++; return c; };

/** Average per day over the last n days, counting only days that have data (so a new install is not watered down). */
export function averagePerDay(days: Days, n: number, now: Date): number {
  const d = daysWithData(days, n, now);
  return d ? Math.round(lastDays(days, n, now).all / d) : 0;
}

export type Range = { id: "today" | "yesterday" | "week" | "month" | "half" | "year"; label: string; totals: Totals };
export function ranges(days: Days, now: Date): Range[] {
  return [
    { id: "today", label: "Today", totals: between(days, now, now) },
    { id: "yesterday", label: "Yesterday", totals: between(days, addDays(now, -1), addDays(now, -1)) },
    { id: "week", label: "Last 7 days", totals: lastDays(days, 7, now) },
    { id: "month", label: "Last 30 days", totals: lastDays(days, 30, now) },
    { id: "half", label: "Last 6 months", totals: lastDays(days, 183, now) },
    { id: "year", label: "Last year", totals: lastDays(days, 365, now) },
  ];
}

// ------------------------------------------------------------------ plan
export function parsePlan(raw: unknown): Plan | null {
  const o = raw as Partial<Plan> | null;
  if (!o || typeof o.limit !== "number" || !(o.limit > 0)) return null;
  return { limit: o.limit, period: o.period === "week" || o.period === "day" ? o.period : "month", day: Math.min(28, Math.max(1, Math.round(Number(o.day) || 1))), count: o.count === "all" ? "all" : "mobile" };
}
/** First day of the plan period that contains `now`. */
export function periodStart(p: Plan, now: Date): Date {
  const t = at0(now);
  if (p.period === "day") return t;
  if (p.period === "week") return addDays(t, -6);
  const s = new Date(t.getFullYear(), t.getMonth(), p.day);
  return t.getDate() < p.day ? new Date(t.getFullYear(), t.getMonth() - 1, p.day) : s;
}
export const periodEnd = (p: Plan, now: Date): Date => {
  const s = periodStart(p, now);
  return p.period === "day" ? s : p.period === "week" ? addDays(s, 6) : addDays(new Date(s.getFullYear(), s.getMonth() + 1, p.day), -1);
};
export const planUsed = (days: Days, p: Plan, now: Date): number => { const t = between(days, periodStart(p, now), now); return p.count === "all" ? t.all : t.mobile; };

export type PlanState = { used: number; limit: number; left: number; percent: number; daysLeft: number; perDayLeft: number; projected: number; willPass: boolean };
/** Where the plan stands, and whether the pace so far would pass the limit before the period ends. */
export function planState(days: Days, p: Plan, now: Date): PlanState {
  const used = planUsed(days, p, now);
  const start = periodStart(p, now), end = periodEnd(p, now);
  const elapsed = Math.max(1, Math.round((at0(now).getTime() - start.getTime()) / 86_400_000) + 1);
  const total = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1);
  const daysLeft = Math.max(0, total - elapsed);
  const projected = Math.round((used / elapsed) * total);
  return { used, limit: p.limit, left: Math.max(0, p.limit - used), percent: Math.min(999, Math.round((used / p.limit) * 100)), daysLeft, perDayLeft: daysLeft ? Math.floor(Math.max(0, p.limit - used) / daysLeft) : Math.max(0, p.limit - used), projected, willPass: projected > p.limit && used < p.limit };
}

// ------------------------------------------------------------------ words
export function bytes(n: number): string {
  if (!(n > 0)) return "0 B";
  if (n < 1000) return `${Math.round(n)} B`;
  if (n < 1e6) return `${Math.round(n / 1e3)} KB`;
  if (n < 1e9) return `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
  return `${(n / 1e9).toFixed(2)} GB`;
}
export const speed = (n: number): string => `${bytes(n)}/s`;
/** "2 GB", "500 MB" typed by a person. Null when not understood. */
export function parseSize(text: string): number | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(gb|g|mb|m|kb|k)?\s*$/i.exec(String(text ?? ""));
  if (!m) return null;
  const n = parseFloat(m[1].replace(",", "."));
  const u = (m[2] ?? "mb").toLowerCase();
  const v = n * (u.startsWith("g") ? 1e9 : u.startsWith("m") ? 1e6 : 1e3);
  return v > 0 && v < 5e13 ? Math.round(v) : null;
}

const split = (t: Totals): string => `Wi-Fi ${bytes(t.wifi)}, mobile data ${bytes(t.mobile)} (downloaded ${bytes(t.down)}, uploaded ${bytes(t.up)})`;

export type DataQuestion = { range: Range["id"] | "plan" | "average"; only?: "wifi" | "mobile" };
/** "how much data did I use today", "mobile data this month", "how much data is left". Null for other sentences. */
export function parseDataQuestion(text: string): DataQuestion | null {
  const t = String(text ?? "").toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!/\b(?:data|internet|wifi|wi fi|mobile data|bandwidth)\b/.test(t)) return null;
  if (!/\b(?:how much|how many|what is|what's|show|tell me|check|did i use|have i used|am i using|used|usage|consumption|left|remaining)\b/.test(t)) return null;
  if (/\b(?:delete|clear|reset|turn off|turn on|set|change)\b/.test(t)) return null;
  const only = /\b(?:wifi|wi fi)\b/.test(t) ? "wifi" : /\bmobile\b/.test(t) ? "mobile" : undefined;
  if (/\b(?:left|remaining|remain|plan|bundle|limit)\b/.test(t)) return { range: "plan", only };
  if (/\baverage\b|\bper day\b|\bdaily average\b/.test(t)) return { range: "average", only };
  if (/\byesterday\b/.test(t)) return { range: "yesterday", only };
  if (/\b(?:year|12 months|twelve months)\b/.test(t)) return { range: "year", only };
  if (/\b(?:6 months|six months|half a year|half year)\b/.test(t)) return { range: "half", only };
  if (/\b(?:month|30 days|thirty days)\b/.test(t)) return { range: "month", only };
  if (/\b(?:week|7 days|seven days)\b/.test(t)) return { range: "week", only };
  return { range: "today", only };
}

export function answer(q: DataQuestion, days: Days, plan: Plan | null, now: Date): string {
  if (!Object.keys(days).length) return "I have not counted anything yet. The meter starts counting when it is switched on, so ask me again in a little while.";
  if (q.range === "plan") {
    if (!plan) return "You have not set a data plan yet. Open Data use and enter your bundle size and the day it renews, and I will tell you what is left.";
    const s = planState(days, plan, now);
    return `You have used ${bytes(s.used)} of ${bytes(s.limit)} (${s.percent}%) on this plan. ${bytes(s.left)} is left for ${s.daysLeft} more day${s.daysLeft === 1 ? "" : "s"}, about ${bytes(s.perDayLeft)} a day.${s.willPass ? ` At this pace you would pass the limit, reaching about ${bytes(s.projected)}.` : ""}`;
  }
  if (q.range === "average") {
    const a = averagePerDay(days, 30, now);
    return `You use about ${bytes(a)} a day on average over the last 30 days that I have counted.`;
  }
  const r = ranges(days, now).find((x) => x.id === q.range)!;
  const t = r.totals;
  const when = r.id === "today" ? "today" : r.id === "yesterday" ? "yesterday" : `in the ${r.label.toLowerCase()}`;
  if (q.only) return `${q.only === "wifi" ? "On Wi-Fi" : "On mobile data"} you used ${bytes(q.only === "wifi" ? t.wifi : t.mobile)} ${when}.`;
  return `You used ${bytes(t.all)} ${when}: ${split(t)}.`;
}
