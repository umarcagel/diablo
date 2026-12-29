import AsyncStorage from "@react-native-async-storage/async-storage";

import { nativeMedia } from "../media/native";
import type { KV } from "./store";

/**
 * Android cannot read one stored value bigger than about 2 MB in one go, so a big list of notes could not be opened at all.
 * When a normal read fails, the value is read again in small pieces. If that fails too, the error is passed on
 * (never an empty answer), so nothing gets saved over data that could not be read.
 */
export const kv: KV = {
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

export * from "./store";
