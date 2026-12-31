/**
 * How a video sits on the screen. Fit shows the whole video; if the video and the screen are almost the same shape (within 6%)
 * it fills the last sliver too, which nobody can see as a stretch. Stretch fills the whole screen (slightly stretched).
 * Crop fills the whole screen without stretching (the edges are trimmed). Pure code, unit tested.
 */
export type FitMode = "fit" | "stretch" | "crop";
export const MODES: readonly FitMode[] = ["fit", "stretch", "crop"];
export const AUTO_FILL = 0.06;
export const nextMode = (m: FitMode): FitMode => MODES[(MODES.indexOf(m) + 1) % MODES.length];
export const modeLabel = (m: FitMode): string => (m === "fit" ? "Fit to screen" : m === "stretch" ? "Stretch to fill" : "Crop to fill");
export const parseMode = (raw: unknown): FitMode => (raw === "stretch" || raw === "crop" ? raw : "fit");

type Size = { w: number; h: number };
/** How far apart two shapes are: 0 is the same shape, 0.06 is 6% different. */
export const shapeGap = (a: Size, b: Size): number => (a.w > 0 && a.h > 0 && b.w > 0 && b.h > 0 ? Math.abs(a.w / a.h / (b.w / b.h) - 1) : 9);

/** The `contentFit` to give the video view. */
export function contentFitFor(mode: FitMode, box: Size, video: Size | null): "contain" | "cover" | "fill" {
  if (mode === "stretch") return "fill";
  if (mode === "crop") return "cover";
  return video && shapeGap(box, video) <= AUTO_FILL ? "fill" : "contain";
}

/** A plain log line with numbers only, so a wrong fit on a phone can be understood from the activity log. */
export function fitLine(screen: Size, box: Size, video: Size | null, mode: FitMode, fit: string): string {
  const r = (s: Size) => `${Math.round(s.w)}x${Math.round(s.h)}`;
  return `Video shown ${r(box)} on a ${r(screen)} screen${video ? `, video ${r(video)}` : ", video size unknown"}, mode ${mode}, drawn as ${fit}${box.w < screen.w - 2 || box.h < screen.h - 2 ? " (the app window is smaller than the screen)" : ""}`;
}
