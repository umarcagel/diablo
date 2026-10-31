import AsyncStorage from "@react-native-async-storage/async-storage";

import type { KV } from "./store";

/** AsyncStorage already matches the small KV interface the store logic needs. */
export const kv: KV = AsyncStorage;

export * from "./store";
