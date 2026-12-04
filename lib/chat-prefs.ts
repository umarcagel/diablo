import { useEffect, useState } from "react";

import { DEFAULT_CHAT_SIZE, parseChatSize, type ChatSize } from "../shared/chat-prefs";
import { kv } from "./storage";

const KEY = "diablo.chat.size.v1";
let current: ChatSize = DEFAULT_CHAT_SIZE;
let loaded = false;
const listeners = new Set<(s: ChatSize) => void>();

async function load() {
  if (loaded) return;
  loaded = true;
  try {
    current = parseChatSize(await kv.getItem(KEY));
    listeners.forEach((l) => l(current));
  } catch {
    /* keep the default */
  }
}

export function setChatSize(s: ChatSize) {
  current = s;
  listeners.forEach((l) => l(s));
  void kv.setItem(KEY, s).catch(() => undefined);
}

/** The chosen chat text size; updates every chat screen when it changes. */
export function useChatSize(): ChatSize {
  const [s, setS] = useState(current);
  useEffect(() => {
    listeners.add(setS);
    void load();
    setS(current);
    return () => void listeners.delete(setS);
  }, []);
  return s;
}
