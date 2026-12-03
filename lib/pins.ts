import { parsePins, togglePin, type Pin } from "../shared/pins";
import type { StoredMessage } from "../shared/backup";
import { kv } from "./storage";

const KEY = "diablo.pins.v1";

export async function loadPins(): Promise<Pin[]> {
  try {
    const raw = await kv.getItem(KEY);
    return raw ? parsePins(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

export async function togglePinned(m: StoredMessage): Promise<Pin[]> {
  const next = togglePin(await loadPins(), m);
  await kv.setItem(KEY, JSON.stringify(next));
  return next;
}

export async function removePin(id: string): Promise<Pin[]> {
  const next = (await loadPins()).filter((p) => p.id !== id);
  await kv.setItem(KEY, JSON.stringify(next));
  return next;
}
