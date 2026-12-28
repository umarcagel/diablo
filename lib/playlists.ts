import { cleanPlaylists, PLAYLISTS_KEY, type Playlist } from "../shared/playlists";
import { logActivity } from "./activity";

async function store() {
  const { default: AsyncStorage } = await import("@react-native-async-storage/async-storage");
  return AsyncStorage;
}

export async function loadPlaylists(): Promise<Playlist[]> {
  try {
    const raw = await (await store()).getItem(PLAYLISTS_KEY);
    return cleanPlaylists(raw ? JSON.parse(raw) : []);
  } catch {
    return [];
  }
}

/** Playlists stay on the phone, permanently. `what` goes to the activity log (names only, nothing private). */
export async function savePlaylists(lists: Playlist[], what?: string): Promise<void> {
  try {
    await (await store()).setItem(PLAYLISTS_KEY, JSON.stringify(lists));
    if (what) void logActivity({ tool: "playlist", summary: what, cat: "file" }).catch(() => undefined);
  } catch {
    /* the list stays on screen; saving is retried on the next change */
  }
}
