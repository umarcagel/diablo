/**
 * Dark mode and text size for Files, done by mapping the colours and font sizes the screens already use.
 * Pure logic (no React Native) so it can be tested.
 */
export type Appearance = "light" | "dark" | "auto";
export type TextSize = "normal" | "large" | "larger";

export const TEXT_SCALE: Record<TextSize, number> = { normal: 1, large: 1.15, larger: 1.3 };

/** Colours used as a background, border or fill. */
const SURFACE: Record<string, string> = {
  "#F9F8F5": "#262523",
  "#FFFFFF": "#2F2D2B",
  "#F0EEE9": "#383633",
  "#E7E4DE": "#42403C",
  "#F4F3EF": "#2B2A28",
  "#EFEDE8": "#383633",
  "#1F1D1B": "#3F3D3A",
  "#E6E1F0": "#3A3650",
  "#FAEBB0": "#5C5224",
};

/** Colours used for writing and icons. */
const INK: Record<string, string> = {
  "#1F1D1B": "#ECE9E2",
  "#4A4743": "#CFCBC3",
  "#77736D": "#A8A39B",
  "#85817B": "#9A958E",
  "#A19D96": "#8A857E",
  "#A31621": "#E5606B",
  "#B4233C": "#F07585",
  "#44546F": "#A9B7D0",
};

const TEXT_PROPS = new Set(["color", "tintColor", "textDecorationColor"]);

/** The dark version of one colour; `prop` says whether it is writing (color) or a surface (backgroundColor, borderColor ...). */
export function darkColor(prop: string, value: string): string {
  const v = value.toUpperCase();
  const map = TEXT_PROPS.has(prop) ? INK : SURFACE;
  return map[v] ?? value;
}

/** A whole style object, with colours darkened and font sizes scaled as asked. */
export function mapStyle<T extends Record<string, unknown>>(style: T, dark: boolean, scale: number): T {
  if (!dark && scale === 1) return style;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(style)) {
    if (dark && typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) && /color$/i.test(k)) out[k] = darkColor(k, v);
    else if (scale !== 1 && (k === "fontSize" || k === "lineHeight") && typeof v === "number") out[k] = Math.round(v * scale * 10) / 10;
    else out[k] = v;
  }
  return out as T;
}

/** The dark version of one named colour from LOOK, when it is used straight in a prop (an icon colour, say). */
const LOOK_DARK: Record<string, string> = {
  bg: "#262523",
  drawer: "#2B2A28",
  card: "#2F2D2B",
  ink: "#ECE9E2",
  soft: "#CFCBC3",
  muted: "#A8A39B",
  faint: "#8A857E",
  quiet: "#9A958E",
  line: "#42403C",
  chip: "#383633",
  bubble: "#383633",
  accent: "#E5606B",
  danger: "#F07585",
  folderDark: "#A9B7D0",
};
export const lookToken = (key: string, value: string, dark: boolean): string => (dark ? LOOK_DARK[key] ?? value : value);

export function nextAppearance(a: Appearance): Appearance {
  return a === "light" ? "dark" : a === "dark" ? "auto" : "light";
}
export const appearanceLabel = (a: Appearance): string => (a === "light" ? "Light" : a === "dark" ? "Dark" : "Follows the phone");
export function nextTextSize(t: TextSize): TextSize {
  return t === "normal" ? "large" : t === "large" ? "larger" : "normal";
}
export const textSizeLabel = (t: TextSize): string => (t === "normal" ? "Normal" : t === "large" ? "Large" : "Larger");
