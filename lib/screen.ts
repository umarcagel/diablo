/** The screen Diablo is showing, so a failure line in the activity log can say where it happened. A plain name only. */
let current = "Chat";
export const setScreen = (name: string): void => { current = name || "Chat"; };
export const getScreen = (): string => current;
let version = "";
export const setVersion = (v: string): void => { version = v; };
export const getVersion = (): string => version;
