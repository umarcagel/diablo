/**
 * A turn that cannot hang the app. The work runs; if the person presses Stop, or it takes too long, the app gets its answer anyway.
 * (A step that never comes back would otherwise leave "Working…" on screen forever.)
 */
export type GuardResult<T> = { ok: true; value: T } | { ok: false; reason: "stopped" | "timeout" };

/** Time without any sign of progress before the app stops waiting. Each step that reports progress starts the count again. */
export const TURN_LIMIT_MS = 240_000;

export function guardTurn<T>(
  work: Promise<T>,
  opts: { ms?: number; setTimer?: (cb: () => void, ms: number) => unknown; clearTimer?: (t: unknown) => void } = {},
): { result: Promise<GuardResult<T>>; stop: () => void; touch: () => void } {
  const setT = opts.setTimer ?? ((cb, ms) => setTimeout(cb, ms));
  const clearT = opts.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  let release: (r: GuardResult<T>) => void = () => {};
  const early = new Promise<GuardResult<T>>((resolve) => (release = resolve));
  let timer = setT(() => release({ ok: false, reason: "timeout" }), opts.ms ?? TURN_LIMIT_MS);
  const touch = () => {
    clearT(timer);
    timer = setT(() => release({ ok: false, reason: "timeout" }), opts.ms ?? TURN_LIMIT_MS);
  };
  const result = Promise.race([work.then((value): GuardResult<T> => ({ ok: true, value })), early]).finally(() => clearT(timer));
  // If the work fails after we gave up on it, that must not become an unhandled error.
  work.catch(() => {});
  return { result, stop: () => release({ ok: false, reason: "stopped" }), touch };
}
