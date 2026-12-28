import type { Track } from "./music-queue";

/** Playlists: named lists of songs (or videos played as audio). Pure helpers; the phone keeps them permanently. */
export const PLAYLISTS_KEY = "diablo.playlists.v1";
export type Playlist = { id: string; name: string; tracks: Track[]; created: string };

export function cleanPlaylists(raw: unknown): Playlist[] {
  if (!Array.isArray(raw)) return [];
  const out: Playlist[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    if (typeof o.id !== "string" || typeof o.name !== "string") continue;
    const tracks = (Array.isArray(o.tracks) ? o.tracks : []).filter((t): t is Track => !!t && typeof (t as Track).path === "string" && typeof (t as Track).name === "string").map((t) => ({ path: t.path, name: t.name }));
    out.push({ id: o.id, name: o.name, tracks, created: typeof o.created === "string" ? o.created : "" });
  }
  return out;
}

export const cleanName = (name: string): string => name.replace(/\s+/g, " ").trim().slice(0, 60);

export function createPlaylist(lists: Playlist[], name: string, tracks: Track[], now = new Date()): Playlist[] {
  const n = cleanName(name) || "New playlist";
  return [...lists, { id: `pl-${now.getTime()}-${lists.length}`, name: n, tracks: dedupe(tracks), created: now.toISOString() }];
}

const dedupe = (tracks: Track[]): Track[] => {
  const seen = new Set<string>();
  return tracks.filter((t) => (seen.has(t.path) ? false : (seen.add(t.path), true)));
};

/** Adds songs the playlist does not have yet. Returns the new lists and how many were really added. */
export function addTracks(lists: Playlist[], id: string, tracks: Track[]): { lists: Playlist[]; added: number } {
  let added = 0;
  const next = lists.map((l) => {
    if (l.id !== id) return l;
    const have = new Set(l.tracks.map((t) => t.path));
    const fresh = dedupe(tracks).filter((t) => !have.has(t.path));
    added = fresh.length;
    return { ...l, tracks: [...l.tracks, ...fresh] };
  });
  return { lists: next, added };
}

export const removeTrack = (lists: Playlist[], id: string, path: string): Playlist[] => lists.map((l) => (l.id === id ? { ...l, tracks: l.tracks.filter((t) => t.path !== path) } : l));

export function moveTrack(lists: Playlist[], id: string, from: number, by: -1 | 1): Playlist[] {
  return lists.map((l) => {
    if (l.id !== id) return l;
    const to = from + by;
    if (from < 0 || to < 0 || from >= l.tracks.length || to >= l.tracks.length) return l;
    const t = [...l.tracks];
    [t[from], t[to]] = [t[to], t[from]];
    return { ...l, tracks: t };
  });
}

export const renamePlaylist = (lists: Playlist[], id: string, name: string): Playlist[] => lists.map((l) => (l.id === id ? { ...l, name: cleanName(name) || l.name } : l));

/** Only call after the person has said yes. */
export const deletePlaylist = (lists: Playlist[], id: string): Playlist[] => lists.filter((l) => l.id !== id);
