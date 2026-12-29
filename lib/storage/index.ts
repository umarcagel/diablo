import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";

import { createNoteFiles, type FS } from "../../shared/note-files";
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

const base = () => `${FileSystem.documentDirectory ?? ""}notes2`;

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

/** Notes live one file per note, so a big pile of notes can never stop the list from opening. The old single value is kept untouched. */
const noteFiles = createNoteFiles(phoneFs, base(), () => plain.getItem(NOTES_KEY));

/** The app's storage. Everything works as before; only where notes are kept has changed. */
export const kv: KV = {
  getItem: (key) => (key === NOTES_KEY ? noteFiles.load() : plain.getItem(key)),
  setItem: (key, value) => (key === NOTES_KEY ? noteFiles.save(value) : plain.setItem(key, value)),
  // Removing the notes never deletes files: every note is moved to removed/ and can be put back.
  removeItem: (key) => (key === NOTES_KEY ? noteFiles.save("[]") : plain.removeItem(key)),
};

export * from "./store";
