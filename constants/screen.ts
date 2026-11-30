import { StatusBar, type ViewStyle } from "react-native";

/** Spacing and corner sizes used by every screen, so the app keeps one rhythm. */
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;
export const RADIUS = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

/** A full-screen page: sits under the status bar, fills the screen, same side margins everywhere. */
export const SCREEN_PANEL: ViewStyle = {
  backgroundColor: "#F9F8F5",
  bottom: 0,
  gap: 0,
  left: 0,
  paddingBottom: 12,
  paddingHorizontal: 16,
  paddingTop: (StatusBar.currentHeight ?? 24) + 6,
  position: "absolute",
  right: 0,
  top: 0,
};
