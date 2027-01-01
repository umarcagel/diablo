/** Small pure helpers for the full-screen viewer: resume positions, turning the screen, skipping. */
export const RESUME_KEY = "diablo.viewer.resume.v1";
const MAX_SAVED = 1_000_000_000;

export type ResumeMap = Record<string, number>;

export function cleanResume(raw: unknown): ResumeMap {
  const out: ResumeMap = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = v;
  }
  return out;
}

/** Remembers where you stopped. Under 5 s in, or within 5 s of the end, counts as "not started" / "finished" and is forgotten. */
export function withPosition(map: ResumeMap, path: string, at: number, duration: number): ResumeMap {
  const next = { ...map };
  delete next[path];
  const done = duration > 0 && at >= duration - 5;
  if (at >= 5 && !done) next[path] = Math.floor(at);
  const keys = Object.keys(next);
  if (keys.length > MAX_SAVED) for (const k of keys.slice(0, keys.length - MAX_SAVED)) delete next[k];
  return next;
}

/** Wide videos turn the phone sideways by themselves. */
export const isWide = (w: number, h: number): boolean => w > 0 && h > 0 && w > h * 1.2;

export const clampSeek = (at: number, delta: number, duration: number): number => {
  const t = at + delta;
  return Math.max(0, duration > 0 ? Math.min(duration, t) : t);
};

export const clock = (s: number): string => {
  const t = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};
