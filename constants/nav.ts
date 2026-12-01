import { initialWindowMetrics } from "react-native-safe-area-context";

/** Space for Android's own bottom buttons, which draw over full-screen pop-ups. At least 48 so the three-button bar never covers our buttons. */
export const NAV_PAD = Math.max(Math.round(initialWindowMetrics?.insets.bottom ?? 0), 48);
