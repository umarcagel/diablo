/**
 * Crash safety net. An error that would close Diablo (or blank a screen) is written to the Activity log first, so it reaches the issues
 * report; the screen shows a calm "Try again" instead of going blank; and a launch that follows an unclean end is noted.
 * Nothing private is logged: only the error's own short message.
 */
import { AppState } from "react-native";

import { logActivity } from "./activity";
import { kv } from "./storage";

const MARK = "diablo.run.v1";
let installed = false;
let lastRejection = 0;

const short = (e: unknown): string => String((e as { message?: string } | null)?.message ?? e ?? "unknown error").replace(/\s+/g, " ").slice(0, 160);

/** A screen failed to draw (called by the error screen). */
export function logScreenFailure(e: unknown): void {
  void logActivity({ tool: "crash", cat: "other", ok: false, summary: `A screen failed and was replaced by the Try again screen: ${short(e)}` });
}

export function installSafetyNet(): void {
  if (installed) return;
  installed = true;
  try {
    const utils = (globalThis as { ErrorUtils?: { getGlobalHandler: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void } }).ErrorUtils;
    const prev = utils?.getGlobalHandler?.();
    utils?.setGlobalHandler?.((error, fatal) => {
      void logActivity({ tool: "crash", cat: "other", ok: false, summary: `${fatal ? "Diablo stopped because of an error" : "An error was caught and Diablo carried on"}: ${short(error)}` });
      // Give the log a moment to be written before the old handler (which may close the app) runs.
      setTimeout(() => { try { prev?.(error, fatal); } catch { /* nothing more to do */ } }, fatal ? 500 : 0);
    });
  } catch { /* the net is best effort */ }
  try {
    const h = (globalThis as { HermesInternal?: { enablePromiseRejectionTracker?: (o: { allRejections: boolean; onUnhandled: (id: number, e: unknown) => void }) => void } }).HermesInternal;
    h?.enablePromiseRejectionTracker?.({
      allRejections: true,
      onUnhandled: (_id, e) => {
        if (Date.now() - lastRejection < 60_000) return; // once a minute is enough
        lastRejection = Date.now();
        void logActivity({ tool: "crash", cat: "other", ok: false, summary: `A background task failed and nothing handled it: ${short(e)}` });
      },
    });
  } catch { /* the net is best effort */ }
}

/** Remembers that the app is running, and notes when the last run did not end cleanly (a crash, the phone short of memory, or swiped away). */
export async function markRun(): Promise<void> {
  try {
    const was = await kv.getItem(MARK);
    if (was === "running") void logActivity({ tool: "stability", cat: "other", summary: "Diablo did not close cleanly last time (a crash, the phone short of memory, or swiped away from recent apps)" });
    await kv.setItem(MARK, "running");
    AppState.addEventListener("change", (s) => { void kv.setItem(MARK, s === "active" ? "running" : "clean").catch(() => undefined); });
  } catch { /* nothing to note */ }
}

let readyLogged = false;
/** Call once when the chat is ready: how long the start took, in milliseconds. */
export function reportReady(): void {
  if (readyLogged) return;
  readyLogged = true;
  const ms = Math.round(typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : 0);
  if (ms > 0) void logActivity({ tool: "startup", cat: "other", summary: `Ready in ${ms} ms` });
}
