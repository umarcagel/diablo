import type { Dispatch, SetStateAction } from "react";

/**
 * Background refreshes must never get in the way of a finger. The root view calls `touched()` on every touch (it only listens, it never
 * takes the touch), and timers ask `calm()` before redrawing anything: while you are touching or a scroll is still gliding, they wait.
 */
let last = 0;
export const touched = (): void => { last = Date.now(); };
export const calm = (ms = 1200): boolean => Date.now() - last > ms;

/** Sets state only when the content really changed, so an unchanged refresh costs no redraw. */
export function setIfChanged<T>(set: Dispatch<SetStateAction<T>>, next: T): void {
  set((cur) => {
    try { return JSON.stringify(cur) === JSON.stringify(next) ? cur : next; } catch { return next; }
  });
}
