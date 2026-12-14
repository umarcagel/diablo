/** Transfer speed and time left, smoothed so the numbers do not jump. Pure helpers, unit tested. */
export type Sample = { t: number; done: number; bps: number; name: string };

/** Folds a new reading into the running speed. A new file or a restart begins again. */
export function nextSample(prev: Sample | null, now: number, done: number, name: string): Sample {
  if (!prev || prev.name !== name || done < prev.done || now <= prev.t) return { t: now, done, bps: 0, name };
  const inst = ((done - prev.done) * 1000) / (now - prev.t);
  const bps = prev.bps > 0 ? prev.bps * 0.7 + inst * 0.3 : inst;
  return { t: now, done, bps, name };
}

const size = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

export function timeLeft(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return "";
  if (seconds < 10) return "a few seconds left";
  if (seconds < 60) return `about ${Math.round(seconds / 5) * 5} seconds left`;
  const m = Math.round(seconds / 60);
  if (m < 60) return `about ${m} min left`;
  const h = Math.floor(m / 60);
  return `about ${h} h ${m % 60} min left`;
}

/** "3.2 MB/s · about 2 min left", or nothing until there is a real reading. */
export function speedText(s: Sample | null, total: number): string {
  if (!s || s.bps < 1000) return "";
  const left = total > s.done ? timeLeft((total - s.done) / s.bps) : "";
  return `${size(s.bps)}/s${left ? ` · ${left}` : ""}`;
}
