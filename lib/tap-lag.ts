/**
 * Slow-tap check: when a finger lands, the app should get its next turn almost at once. If it takes longer, the app was busy
 * and the tap would have felt slow. Only a number and the screen name go in the activity log, at most one line every ten minutes.
 */
import { logActivity } from "./activity";
import { getScreen } from "./screen";
import { tapLine } from "../shared/smooth";

let lastLogged = 0;
let waiting = false;

/** Call on a touch start (listening only). */
export function tapStart(): void {
  if (waiting) return;
  waiting = true;
  const t0 = Date.now();
  setTimeout(() => {
    waiting = false;
    const line = tapLine(Date.now() - t0, getScreen());
    if (!line || Date.now() - lastLogged < 10 * 60_000) return;
    lastLogged = Date.now();
    void logActivity({ tool: "smoothness", cat: "other", summary: line });
  }, 0);
}

let lastTyped = 0;

/** Call when a letter is typed into a note: a line goes in the log when the note took a long time to show it. Numbers only, never the text. */
export function typingLag(length: number): void {
  const t0 = Date.now();
  requestAnimationFrame(() => {
    const ms = Date.now() - t0;
    if (ms < 250 || Date.now() - lastTyped < 10 * 60_000) return;
    lastTyped = Date.now();
    void logActivity({ tool: "smoothness", cat: "other", summary: `Slow typing: a note of about ${Math.round(length / 1000)}k letters took ${ms} ms to show a typed letter` });
  });
}
