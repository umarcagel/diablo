/** Alarm intensity and melody choices. Pure data and parsing, unit tested. */
export type Intensity = 0 | 1 | 2;

export const INTENSITIES: ReadonlyArray<{ id: Intensity; label: string; hint: string }> = [
  { id: 0, label: "Calm", hint: "Starts soft and rises slowly, with long pauses." },
  { id: 1, label: "Firm", hint: "Starts clearly audible, gets louder and quicker, shorter pauses." },
  { id: 2, label: "Aggressive", hint: "Full volume, fast and urgent from the start." },
];

export const DEFAULT_INTENSITY: Intensity = 1;

export type MelodyGroup = "gentle" | "bright" | "urgent";
export const MELODIES: ReadonlyArray<{ n: number; name: string; group: MelodyGroup }> = [
  { n: 1, name: "Soft dawn", group: "gentle" },
  { n: 2, name: "Quiet morning", group: "gentle" },
  { n: 3, name: "Slow sunrise", group: "gentle" },
  { n: 4, name: "Harp garden", group: "gentle" },
  { n: 5, name: "Sunrise bells", group: "bright" },
  { n: 6, name: "Morning march", group: "bright" },
  { n: 7, name: "Birdsong", group: "bright" },
  { n: 8, name: "Kalimba waltz", group: "bright" },
  { n: 9, name: "Rise up", group: "urgent" },
  { n: 10, name: "Two-tone pulse", group: "urgent" },
  { n: 11, name: "Drum march", group: "urgent" },
  { n: 12, name: "Fanfare", group: "urgent" },
];

/** Reads the native "intensity,melody" text; anything odd falls back to the defaults. */
export function parseStyle(raw: unknown): { intensity: Intensity; melody: number } {
  const m = /^(\d),(\d{1,2})$/.exec(String(raw ?? ""));
  if (!m) return { intensity: DEFAULT_INTENSITY, melody: 0 };
  const i = Number(m[1]);
  const mel = Number(m[2]);
  return { intensity: (i >= 0 && i <= 2 ? i : DEFAULT_INTENSITY) as Intensity, melody: mel >= 0 && mel <= MELODIES.length ? mel : 0 };
}

/** The sentence shown after the app finds out Android ended it. */
export function exitNotice(reason: string | undefined): string | null {
  if (reason === "force_stop") {
    return "Diablo AI was force-stopped, which makes Android cancel all alarms. I have set your alarms again. To avoid this, close the app by swiping it away from recent apps instead of using Force stop.";
  }
  return null;
}
