/** Access to the phone's video reader (modules/diablo-media). Returns null on builds without it. */
export type NativeMedia = {
  videoInfo(uri: string): Promise<{ durationMs: number; width: number; height: number }>;
  extractFrames(uri: string, timesMs: number[], maxWidth: number): Promise<{ atMs: number; data: string }[]>;
};

export function nativeMedia(): NativeMedia | null {
  try {
    const m = (globalThis as unknown as { expo?: { modules?: { DiabloMedia?: NativeMedia } } }).expo?.modules?.DiabloMedia;
    return m ?? null;
  } catch {
    return null;
  }
}
