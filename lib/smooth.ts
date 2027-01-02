import { logActivity } from "./activity";
import { touched } from "./calm";
import { lineFor, openLine, tick, type Session } from "../shared/smooth";

let session: Session | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let lastLogged = 0;
const say = (summary: string) => {
  if (Date.now() - lastLogged < 10 * 60_000) return; // at most one line every 10 minutes
  lastLogged = Date.now();
  void logActivity({ tool: "smoothness", cat: "other", summary });
};

/** Call from a list's onScroll. A stutter is logged (rarely) with numbers only. */
export function scrollTick(where: string): void {
  touched();
  const r = tick(session, Date.now());
  session = r.s;
  if (r.done) { const l = lineFor(r.done, where); if (l) say(l); }
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { if (session) { const l = lineFor(session, where); if (l) say(l); session = null; } }, 1600);
}

/** Call when a picture or video has appeared, with how long it took from the tap. */
export function openTook(kind: "picture" | "video", ms: number): void {
  const l = openLine(kind, ms);
  if (l) say(l);
}
