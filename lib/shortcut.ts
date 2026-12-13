/** Launcher shortcuts: the shortcut route leaves a note here and the chat screen picks it up (cold start or already open). */
import { kv } from "./storage";

export type ShortcutKind = "notes" | "alarm" | "phone" | "files";
const KEY = "diablo.shortcut.v1";
const listeners = new Set<() => void>();

export const isShortcut = (v: unknown): v is ShortcutKind => v === "notes" || v === "alarm" || v === "phone" || v === "files";

export async function leaveShortcut(kind: ShortcutKind): Promise<void> {
  try {
    await kv.setItem(KEY, kind);
  } catch {
    /* nothing to do */
  }
  listeners.forEach((l) => l());
}

/** The waiting shortcut, once. */
export async function takeShortcut(): Promise<ShortcutKind | null> {
  try {
    const v = await kv.getItem(KEY);
    if (!v) return null;
    await kv.removeItem(KEY);
    return isShortcut(v) ? v : null;
  } catch {
    return null;
  }
}

export function onShortcut(cb: () => void): () => void {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}
