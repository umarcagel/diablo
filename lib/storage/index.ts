import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";

import { createNoteFiles, keyedAdapter as keyed, type FS } from "../../shared/note-files";
import { nativeMedia } from "../media/native";
import type { KV } from "./store";

const NOTES_KEY = "diablo.notes.v1";

/**
 * Plain stored values. Android cannot read one value bigger than about 2 MB in one go, so when a normal read fails
 * the value is read again in small pieces. If that fails too, the error is passed on (never an empty answer),
 * so nothing gets saved over data that could not be read.
 */
const plain: KV = {
  async getItem(key) {
    try {
      return await AsyncStorage.getItem(key);
    } catch (e) {
      let piecewise: string | null = null;
      try {
        piecewise = (await nativeMedia()?.readStorage?.(key)) ?? null;
      } catch {
        piecewise = null;
      }
      if (piecewise !== null) return piecewise;
      throw e;
    }
  },
  setItem: (key, value) => AsyncStorage.setItem(key, value),
  removeItem: (key) => AsyncStorage.removeItem(key),
};

const root = (dir: string) => `${FileSystem.documentDirectory ?? ""}${dir}`;

const phoneFs: FS = {
  async read(path) {
    try {
      const info = await FileSystem.getInfoAsync(path);
      return info.exists ? await FileSystem.readAsStringAsync(path) : null;
    } catch {
      return null;
    }
  },
  write: (path, text) => FileSystem.writeAsStringAsync(path, text),
  move: (from, to) => FileSystem.moveAsync({ from, to }),
  remove: (path) => FileSystem.deleteAsync(path, { idempotent: true }),
  async list(dir) {
    try {
      return await FileSystem.readDirectoryAsync(dir);
    } catch {
      return [];
    }
  },
  async ensureDir(dir) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => undefined);
  },
};

type Filed = { load(): Promise<string | null>; save(text: string): Promise<void>; empty: string };

function filed(dir: string, key: string, adapt?: typeof keyed): Filed {
  const files = createNoteFiles(phoneFs, root(dir), async () => {
    const raw = await plain.getItem(key);
    return raw !== null && adapt ? adapt.toList(raw) : raw;
  });
  return {
    load: async () => {
      const text = await files.load();
      return text !== null && adapt ? adapt.fromList(text) : text;
    },
    save: (text) => files.save(adapt ? adapt.toList(text) : text),
    empty: adapt ? "{}" : "[]",
  };
}

/**
 * Notes, the history of every note, memories and tasks live one file per item, so a big pile of notes can never stop a list from opening.
 * The old single value is kept untouched. Removing never deletes: everything is moved to a removed folder.
 */
const FILED: Record<string, Filed> = {
  [NOTES_KEY]: filed("notes2", NOTES_KEY),
  "diablo.notehist.v1": filed("notehist2", "diablo.notehist.v1", keyed),
  "diablo.memories.v1": filed("memories2", "diablo.memories.v1"),
  "diablo.tasks.v1": filed("tasks2", "diablo.tasks.v1"),
};

/** The app's storage. Everything works as before; only where some big values are kept has changed. */
export const kv: KV = {
  getItem: (key) => (FILED[key] ? FILED[key].load() : plain.getItem(key)),
  setItem: (key, value) => (FILED[key] ? FILED[key].save(value) : plain.setItem(key, value)),
  removeItem: (key) => (FILED[key] ? FILED[key].save(FILED[key].empty) : plain.removeItem(key)),
};

export * from "./store";
