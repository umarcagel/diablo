/**
 * Phone settings, phone status and file manager, on top of the native DiabloAlarm module.
 * Every change is confirmed by the caller first. Missing one-time Android permissions are explained and the
 * right settings screen is opened; nothing is changed until the user has granted them.
 */
import { dueForRefresh } from "../shared/index-policy";
import { nativeAlarm } from "./alarm-native";

type Native = Record<string, (...args: never[]) => unknown>;
const native = (): Native | null => nativeAlarm() as unknown as Native | null;
/** The newer file functions live in a second native module, DiabloFiles. */
export const nativeFiles = (): Native | null => {
  try {
    return ((globalThis as unknown as { expo?: { modules?: { DiabloFiles?: Native } } }).expo?.modules?.DiabloFiles ?? null) as Native | null;
  } catch {
    return null;
  }
};
/** DiabloLink: the speed meter, Wi-Fi scan and Share Diablo live here. */
export const nativeLink = (): Native | null => {
  try {
    return ((globalThis as unknown as { expo?: { modules?: { DiabloLink?: Native } } }).expo?.modules?.DiabloLink ?? null) as Native | null;
  } catch {
    return null;
  }
};
/** The module that has the function: DiabloAlarm first, then DiabloFiles, then DiabloLink. */
export function nativeFor(name: string): { mod: Native; fn: (...a: unknown[]) => unknown } | null {
  for (const m of [native(), nativeFiles(), nativeLink()]) {
    const fn = m?.[name] as ((...a: unknown[]) => unknown) | undefined;
    if (m && fn) return { mod: m, fn };
  }
  return null;
}
const call = (name: string, ...args: unknown[]): unknown => {
  const t = nativeFor(name);
  if (!t) throw new Error("This build of the app cannot do that yet.");
  return t.fn.apply(t.mod, args);
};

export type NativeResult = { ok: boolean; data?: Record<string, unknown>; error?: string; needs?: "write_settings" | "dnd" | "all_files" | "usage_access" };

export function parseNative(raw: unknown): NativeResult {
  try {
    const o = JSON.parse(String(raw)) as Record<string, unknown>;
    if (typeof o.error === "string") {
      if (o.error === "needs_write_settings") return { ok: false, needs: "write_settings", error: "Android needs your one-time permission to modify system settings." };
      if (o.error === "needs_dnd_access") return { ok: false, needs: "dnd", error: "Android needs your one-time “Do not disturb access” permission." };
      if (o.error === "needs_usage_access") return { ok: false, needs: "usage_access", error: "Android needs your one-time “Usage access” permission." };
      if (o.error === "needs_all_files") return { ok: false, needs: "all_files", error: "Android needs your one-time “All files access” permission." };
      return { ok: false, error: o.error };
    }
    return { ok: true, data: o };
  } catch {
    return { ok: false, error: "The phone returned something unexpected." };
  }
}

export const hasModule = () => native() !== null;

export function openPermissionScreen(needs: "write_settings" | "dnd" | "all_files") {
  if (needs === "write_settings") call("openWriteSettings");
  else if (needs === "dnd") call("openDndAccess");
  else call("openAllFilesSettings");
}

export const NEEDS_TEXT: Record<"write_settings" | "dnd" | "all_files", string> = {
  write_settings: "To change brightness or the screen timeout, Android needs you to switch on “Allow modifying system settings” for Diablo AI. Open that screen now?",
  dnd: "To change the ringer volume or do not disturb, Android needs you to switch on “Do not disturb access” for Diablo AI. Open that screen now?",
  all_files: "To work with your files, Android needs you to switch on “Allow access to manage all files” for Diablo AI. It can never see other apps' private data. Open that screen now?",
};

/** Calls a native function that returns JSON text. */
export function nativeJson(name: string, ...args: unknown[]): NativeResult {
  return parseNative(call(name, ...args));
}

export function nativeString(name: string, ...args: unknown[]): string {
  return String(call(name, ...args) ?? "");
}

export function nativeBool(name: string, ...args: unknown[]): boolean {
  return Boolean(call(name, ...args));
}

export function nativeVoid(name: string, ...args: unknown[]): void {
  call(name, ...args);
}

/** Kept for old callers. Nothing in the recycle folder is ever emptied by itself any more: only you empty it. */
export function purgeOldRecycle(): void { /* intentionally does nothing */ }

const INDEX_OFF_KEY = "diablo.index.off";

/** Builds or updates the private file index in the background, if file access is allowed and the user has not turned it off. */
export async function startIndexIfAllowed(): Promise<void> {
  try {
    if (!native() || !nativeBool("hasAllFiles")) return;
    const { default: AsyncStorage } = await import("@react-native-async-storage/async-storage");
    if ((await AsyncStorage.getItem(INDEX_OFF_KEY)) === "1") {
      call("indexBackground", false);
      return;
    }
    call("indexBackground", true);
    // The saved list is walked through again only when the last walk is over 6 hours old (or never happened).
    const last = Number((await AsyncStorage.getItem("diablo.index.refreshed.v1")) ?? 0);
    if (dueForRefresh(last, Date.now())) {
      call("indexRefresh", true);
      await AsyncStorage.setItem("diablo.index.refreshed.v1", String(Date.now()));
    }
  } catch {
    /* best effort */
  }
}

export async function setIndexEnabled(on: boolean): Promise<void> {
  const { default: AsyncStorage } = await import("@react-native-async-storage/async-storage");
  try {
    call("indexBackground", on);
  } catch {
    /* older build */
  }
  if (on) {
    await AsyncStorage.removeItem(INDEX_OFF_KEY);
    await startIndexIfAllowed();
  } else {
    await AsyncStorage.setItem(INDEX_OFF_KEY, "1");
    try {
      call("indexClear");
    } catch {
      /* nothing to clear */
    }
  }
}

export async function isIndexEnabled(): Promise<boolean> {
  try {
    const { default: AsyncStorage } = await import("@react-native-async-storage/async-storage");
    return (await AsyncStorage.getItem(INDEX_OFF_KEY)) !== "1";
  } catch {
    return true;
  }
}
