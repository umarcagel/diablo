import { DEFAULT_PREFS, parsePrefs, type NotesPrefs } from "../shared/notes-prefs";
import { kv } from "./storage";

const KEY = "diablo.notes.prefs.v1";

export async function loadNotesPrefs(): Promise<NotesPrefs> {
  try {
    const raw = await kv.getItem(KEY);
    return raw ? parsePrefs(JSON.parse(raw)) : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

export async function saveNotesPrefs(p: NotesPrefs): Promise<void> {
  await kv.setItem(KEY, JSON.stringify(p));
}
