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
