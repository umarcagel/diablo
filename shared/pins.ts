/** Pinned replies: a short list you can come back to. The text is kept, so a pin survives even if the chat is deleted. */
import type { StoredMessage } from "./backup";

export type Pin = { id: string; text: string; role: "user" | "assistant"; at: string };

export const MAX_PINS = 1_000_000;

export function togglePin(pins: Pin[], m: Pick<StoredMessage, "id" | "text" | "role">, now = new Date()): Pin[] {
  if (pins.some((p) => p.id === m.id)) return pins.filter((p) => p.id !== m.id);
  return [{ id: m.id, text: m.text.slice(0, 20_000), role: m.role, at: now.toISOString() }, ...pins].slice(0, MAX_PINS);
}

export function parsePins(raw: unknown): Pin[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p): p is Pin => !!p && typeof p.id === "string" && typeof p.text === "string" && typeof p.at === "string" && (p.role === "user" || p.role === "assistant"))
    .slice(0, MAX_PINS);
}
