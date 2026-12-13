/** Snooze rules: how long a snooze lasts and how many are allowed. Pure helpers, unit tested. */
export const SNOOZE_LENGTHS = [5, 10, 15, 20] as const;
/** 0 means no limit. */
export const SNOOZE_LIMITS = [0, 1, 2, 3, 5] as const;
export const DEFAULT_SNOOZE = { minutes: 10, max: 0 };
export type SnoozeRules = { minutes: number; max: number };

/** Reads the native "minutes,max" text; anything odd falls back to the defaults. */
export function parseSnooze(raw: unknown): SnoozeRules {
  const m = /^(\d{1,2}),(\d{1,2})$/.exec(String(raw ?? ""));
  if (!m) return { ...DEFAULT_SNOOZE };
  const minutes = Number(m[1]);
  const max = Number(m[2]);
  return {
    minutes: (SNOOZE_LENGTHS as readonly number[]).includes(minutes) ? minutes : DEFAULT_SNOOZE.minutes,
    max: (SNOOZE_LIMITS as readonly number[]).includes(max) ? max : DEFAULT_SNOOZE.max,
  };
}

export function snoozeAllowed(used: number, max: number): boolean {
  return max <= 0 || used < max;
}

export const limitLabel = (n: number) => (n <= 0 ? "No limit" : n === 1 ? "Once" : `${n} times`);
