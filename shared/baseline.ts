/** Baselines and anomaly detection for the Device Guardian. Pure maths over daily numbers recorded on the phone. */
export type Series = Record<string, Record<string, number>>; // pkg -> day -> value
export type SeriesBundle = { screenMinutes?: Series; dataMb?: Series; notifications?: Series; names?: Record<string, string>; today?: string };
export type Anomaly = { pkg: string; name: string; metric: "screen" | "data" | "notifications"; today: number; mean: number; ratio: number };

export const MIN_DAYS = 5;
const FLOOR = { screen: 30, data: 20, notifications: 20 } as const;

export function meanStd(v: number[]): { mean: number; std: number } {
  if (!v.length) return { mean: 0, std: 0 };
  const mean = v.reduce((n, x) => n + x, 0) / v.length;
  const std = Math.sqrt(v.reduce((n, x) => n + (x - mean) ** 2, 0) / v.length);
  return { mean, std };
}

function scan(series: Series | undefined, metric: Anomaly["metric"], today: string, names: Record<string, string>, out: Anomaly[]): void {
  if (!series) return;
  for (const [pkg, days] of Object.entries(series)) {
    const now = days[today] ?? 0;
    const prior = Object.entries(days).filter(([d]) => d < today).map(([, n]) => n);
    if (prior.length < MIN_DAYS || now < FLOOR[metric]) continue;
    const { mean, std } = meanStd(prior);
    if (now >= mean + 2 * std && now >= 2 * Math.max(mean, 1)) out.push({ pkg, name: names[pkg] ?? pkg, metric, today: now, mean, ratio: now / Math.max(mean, 1) });
  }
}

export function detectAnomalies(b: SeriesBundle): Anomaly[] {
  const out: Anomaly[] = [];
  const today = b.today ?? "";
  const names = b.names ?? {};
  scan(b.dataMb, "data", today, names, out);
  scan(b.screenMinutes, "screen", today, names, out);
  scan(b.notifications, "notifications", today, names, out);
  return out.sort((x, y) => y.ratio - x.ratio);
}

export function describeAnomalies(list: Anomaly[], daysOfHistory: number): string {
  if (!list.length) {
    return daysOfHistory < MIN_DAYS
      ? `Still learning what is normal for your phone (${daysOfHistory} of ${MIN_DAYS} days recorded). Switch on the Guardian's background watch and check again in a few days.`
      : "Nothing unusual today. Every app is within its normal range.";
  }
  const x = (r: number) => (r >= 10 ? `${Math.round(r)}x` : `${r.toFixed(1).replace(/\.0$/, "")}x`);
  return list.slice(0, 8).map((a) => {
    const word = a.metric === "data" ? `${Math.round(a.today)} MB of data` : a.metric === "screen" ? `${Math.round(a.today)} min of screen time` : `${Math.round(a.today)} notifications`;
    const usual = a.metric === "data" ? `${Math.round(a.mean)} MB` : a.metric === "screen" ? `${Math.round(a.mean)} min` : `${Math.round(a.mean)}`;
    return `${a.name} used ${x(a.ratio)} its usual ${a.metric === "data" ? "data" : a.metric === "screen" ? "screen time" : "notifications"} today: ${word} (usually about ${usual}).`;
  }).join("\n");
}

export function daysRecorded(b: SeriesBundle): number {
  const days = new Set<string>();
  for (const s of [b.screenMinutes, b.dataMb, b.notifications]) for (const d of Object.values(s ?? {})) for (const k of Object.keys(d)) days.add(k);
  return days.size;
}
