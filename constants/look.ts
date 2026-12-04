/** The app's look: warm paper background, quiet greys, one crimson accent, a serif voice for the assistant. */
export const LOOK = {
  bg: "#F9F8F5",
  drawer: "#F4F3EF",
  card: "#FFFFFF",
  ink: "#1F1D1B",
  soft: "#4A4743",
  muted: "#77736D",
  /** Placeholders and disabled text. */
  faint: "#A19D96",
  /** Quiet unselected icons and secondary labels. */
  quiet: "#85817B",
  good: "#2E9E5B",
  /** Folder pictures in Files, and the darker blue-grey for file icons and badges. */
  folder: "#8FA0BF",
  folderDark: "#44546F",
  line: "#E7E4DE",
  chip: "#F0EEE9",
  bubble: "#EFEDE8",
  accent: "#A31621",
  danger: "#B4233C",
  /** Highlighter pen in notes. */
  mark: "#FAEBB0",
  /** Android's own serif (Noto Serif); no font files to ship. */
  serif: "serif",
} as const;

/** Colours for the drawn icons (components/art-icons.tsx): crimson, charcoal, steel blue, forest green, a little gold. */
export const ART = {
  crimson: "#781A29",
  crimsonLight: "#9C2738",
  charcoal: "#2A2A2A",
  charcoalLight: "#4A4A4A",
  steel: "#5A6F82",
  steelLight: "#7D93A8",
  forest: "#1A3A2C",
  forestLight: "#2F5A45",
  gold: "#E5C158",
  silver: "#C9CDD2",
  white: "#FFFFFF",
} as const;

/** Soft depth for cards and floating buttons: a light, warm shadow instead of a hard border. */
export const LIFT = {
  shadowColor: LOOK.ink,
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.08,
  shadowRadius: 8,
  elevation: 3,
} as const;
/** A little more lift, for things that float above the page (sheets, buttons that sit over content). */
export const LIFT_HIGH = { ...LIFT, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.14, shadowRadius: 14, elevation: 8 } as const;
