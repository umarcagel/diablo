/** Which part of the day an hour is in, so spoken lines never say "good morning" at 3 in the afternoon. */
export type Daypart = "morning" | "afternoon" | "evening" | "night";

export function daypartOf(hour: number): Daypart {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 5 && h < 12) return "morning";
  if (h >= 12 && h < 17) return "afternoon";
  if (h >= 17) return "evening";
  return "night";
}

export function greetingFor(hour: number): string {
  const p = daypartOf(hour);
  return p === "morning" ? "Good morning" : p === "afternoon" ? "Good afternoon" : p === "evening" ? "Good evening" : "Hello";
}

const WAKE_WORDS = /\b(wake|get up|morning|alarm|rise|school|work|gym|run|class|church|flight|train|bus)\b/i;

/**
 * True for a real wake-up alarm: a morning hour and either no label or a label about getting up.
 * Anything else (a reminder at 2 pm, or "pay the rent" at 6:30) is a reminder, and is spoken as one.
 */
export function isWakeUp(a: { hour: number; label?: string }): boolean {
  const h = a.hour;
  if (h < 4 || h > 10) return false;
  const label = a.label?.trim();
  return !label || WAKE_WORDS.test(label);
}
