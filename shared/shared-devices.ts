/** Pure helpers for the shared clipboard and quiet time between the user's own devices. */
export type Clip = { text: string; from: string; at: number };
export const MAX_CLIPS = 1_000_000_000;
export const MAX_CLIP_TEXT = 1_000_000;

/** Adds a copy to the front of the recent list (the same text moves to the front instead of repeating). */
export function addClip(list: Clip[], text: string, from: string, at: number): Clip[] {
  if (!text.trim() || text.length > MAX_CLIP_TEXT) return list;
  return [{ text, from, at }, ...list.filter((c) => c.text !== text)].slice(0, MAX_CLIPS);
}

export type ClipState = { last: string; received: string };

/** Looks at what is on the clipboard now: should it be shared? Text that came from another device is never sent back. */
export function decideShare(s: ClipState, now: string): { share: boolean; state: ClipState } {
  const t = now.trim();
  if (!t || t === s.last) return { share: false, state: s };
  const state = { ...s, last: t };
  if (t === s.received || t.length > MAX_CLIP_TEXT) return { share: false, state };
  return { share: true, state };
}

export function parseClips(raw: string | null): Clip[] {
  try {
    const a = JSON.parse(raw ?? "[]");
    return Array.isArray(a) ? a.filter((c) => c && typeof c.text === "string").slice(0, MAX_CLIPS).map((c) => ({ text: String(c.text), from: String(c.from ?? ""), at: Number(c.at) || 0 })) : [];
  } catch {
    return [];
  }
}
