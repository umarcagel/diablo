/** Appearance (light, dark, follows the phone) and text size for Files. Saved on the phone. */
import { useSyncExternalStore } from "react";
import { Appearance as RNAppearance } from "react-native";
import { kv } from "./storage";
import { lookToken, mapStyle, TEXT_SCALE, type Appearance, type TextSize } from "../shared/files-theme";

const KEY = "diablo.files.look.v1";
let appearance: Appearance = "light";
let textSize: TextSize = "normal";
const listeners = new Set<() => void>();
let version = 0;

export const isDarkNow = (): boolean => appearance === "dark" || (appearance === "auto" && RNAppearance.getColorScheme() === "dark");
const scaleNow = (): number => TEXT_SCALE[textSize];

function emit() {
  version++;
  listeners.forEach((l) => l());
}

RNAppearance.addChangeListener(() => {
  if (appearance === "auto") emit();
});

export async function loadFilesLook(): Promise<void> {
  try {
    const raw = await kv.getItem(KEY);
    if (!raw) return;
    const o = JSON.parse(raw) as { a?: Appearance; t?: TextSize };
    if (o.a === "light" || o.a === "dark" || o.a === "auto") appearance = o.a;
    if (o.t === "normal" || o.t === "large" || o.t === "larger") textSize = o.t;
    emit();
  } catch {
    // keep the defaults
  }
}

function save() {
  void kv.setItem(KEY, JSON.stringify({ a: appearance, t: textSize })).catch(() => undefined);
}
export const getAppearance = (): Appearance => appearance;
export const getTextSize = (): TextSize => textSize;
export function setAppearance(a: Appearance) {
  appearance = a;
  save();
  emit();
}
export function setTextSize(t: TextSize) {
  textSize = t;
  save();
  emit();
}

/** Re-draws the screen that calls it whenever the look changes. */
export function useFilesLook(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
}

/** A styles object that is read fresh on every render, so a change of look shows at once. */
export function themedStyles<T extends Record<string, any>>(base: T): T {
  let key = "";
  let cache: Record<string, unknown> = {};
  return new Proxy(base, {
    get(target, prop: string) {
      const k = `${isDarkNow()}-${scaleNow()}`;
      if (k !== key) {
        key = k;
        cache = {};
      }
      if (!(prop in cache)) {
        const v = (target as Record<string, unknown>)[prop];
        cache[prop] = v && typeof v === "object" && !Array.isArray(v) ? mapStyle(v as Record<string, unknown>, isDarkNow(), scaleNow()) : v;
      }
      return cache[prop];
    },
  });
}

/** The app's colour list, with the dark version handed out when dark mode is on (for icon colours and the like). */
export function themedLook<T extends Record<string, string>>(look: T): T {
  return new Proxy(look, {
    get(target, prop: string) {
      const v = (target as Record<string, string>)[prop];
      return typeof v === "string" ? lookToken(prop, v, isDarkNow()) : v;
    },
  });
}
