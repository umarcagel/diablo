/** Turns a caught error into one short, safe line for the activity log. Never holds user text: only where it happened and the error's own message. */
export function errorLine(where: string, e: unknown): string {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const msg = raw.replace(/\s+/g, " ").replace(/(key|token|bearer|secret|password)[=:\s]+\S+/gi, "$1 …").trim().slice(0, 140);
  return `${where} failed${msg ? `: ${msg}` : ""}`;
}

/** Same place + same message is reported at most once per window, so a loop cannot flood the log. */
export function makeLimiter(windowMs = 5 * 60_000, now: () => number = Date.now) {
  const seen = new Map<string, number>();
  return (line: string): boolean => {
    const t = now();
    const last = seen.get(line);
    if (last !== undefined && t - last < windowMs) return false;
    seen.set(line, t);
    if (seen.size > 500) for (const [k, v] of seen) if (t - v >= windowMs) seen.delete(k);
    return true;
  };
}
