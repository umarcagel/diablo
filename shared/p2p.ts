/**
 * Peer-to-peer skill sharing, with no server: each Diablo has a signing key; a skill bundle is a file signed with it that
 * can be sent through any messenger. A bundle is only taken in when its signature is good AND the person has approved
 * the sender's key. Skills in it still go through the normal safety tiers (shared/taught-skills.ts).
 * Pure logic: checking a signature is done by the phone and passed in as a flag, so this is unit tested.
 */
import { parseSkills, type Skill } from "./taught-skills";

export const BUNDLE_MAX = 300_000;
export type Bundle = { key: string; name: string; payload: string; sig: string };
export type Trusted = { id: string; key: string; name: string; at: number };

/** A short, readable id for a public key: eight letters and digits that you can say aloud or compare on a call. */
export function shortId(key: string): string {
  let a = 5381, b = 52711;
  for (let i = 0; i < key.length; i++) { a = ((a << 5) + a + key.charCodeAt(i)) | 0; b = ((b << 5) ^ b ^ key.charCodeAt(i) * 31) | 0; }
  const s = ((a >>> 0).toString(36) + (b >>> 0).toString(36)).replace(/[^a-z0-9]/g, "");
  return s.padStart(8, "x").slice(0, 8);
}

const b64 = (s: unknown, max: number): s is string => typeof s === "string" && s.length > 20 && s.length <= max && /^[A-Za-z0-9+/=]+$/.test(s);
const plainName = (s: unknown): string => (typeof s === "string" ? s.replace(/[^A-Za-z0-9' -]/g, "").trim().slice(0, 30) : "") || "another Diablo";

/** What is signed: exactly this text. */
export const payloadOf = (skills: Skill[], at: number): string => JSON.stringify({ at, skills });

/** The file text for sharing. `sig` comes from the phone's key. */
export const makeBundle = (key: string, name: string, payload: string, sig: string): string => JSON.stringify({ diablo: "skills", v: 1, key, name: plainName(name), payload, sig });

/** Reads a shared file. Null when it is not a skill bundle or is too big or malformed. Never throws. */
export function parseBundle(text: string): Bundle | null {
  try {
    if (typeof text !== "string" || text.length > BUNDLE_MAX) return null;
    const o = JSON.parse(text) as Record<string, unknown>;
    if (o.diablo !== "skills" || o.v !== 1 || !b64(o.key, 300) || !b64(o.sig, 200) || typeof o.payload !== "string" || o.payload.length > BUNDLE_MAX - 1000) return null;
    return { key: o.key, name: plainName(o.name), payload: o.payload, sig: o.sig };
  } catch { return null; }
}

/** The skills inside, checked by the same strict rules as everything else. Only called after the signature passed. */
export function skillsIn(b: Bundle): Skill[] {
  try { return parseSkills((JSON.parse(b.payload) as { skills?: unknown }).skills, "device", b.name).map((s) => ({ ...s, at: 0 })); } catch { return []; }
}

export type Verdict = { kind: "badsig" } | { kind: "unknown"; id: string; name: string } | { kind: "trusted"; name: string };
/** badsig: refuse. unknown: ask the person whether to trust this key. trusted: take the skills in. */
export function judgeBundle(b: Bundle, validSignature: boolean, trusted: Trusted[], ownKey: string): Verdict {
  if (!validSignature) return { kind: "badsig" };
  const t = trusted.find((x) => x.key === b.key);
  if (t) return { kind: "trusted", name: t.name };
  if (b.key === ownKey) return { kind: "trusted", name: "you" };
  return { kind: "unknown", id: shortId(b.key), name: b.name };
}

export const parseTrusted = (raw: unknown): Trusted[] => (Array.isArray(raw) ? raw.filter((t): t is Trusted => !!t && typeof t.key === "string" && typeof t.id === "string" && typeof t.name === "string").slice(0, 50) : []);
export const addTrusted = (cur: Trusted[], key: string, name: string, at: number): Trusted[] => (cur.some((t) => t.key === key) ? cur : [...cur, { id: shortId(key), key, name: plainName(name), at }].slice(-50));

// ------------------------------------------------------------------ chat commands
export type P2pCmd = { kind: "share" } | { kind: "import" } | { kind: "who" } | { kind: "mykey" } | { kind: "trust" | "untrust"; who: string };
export function parseP2pCmd(text: string): P2pCmd | null {
  const t = String(text ?? "").toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
  if (/^(?:share|export|send|give) (?:my |all my )?(?:skills|skill file|skills file)(?: to (?:a friend|someone|another diablo))?$/.test(t)) return { kind: "share" };
  if (/^(?:import|add|load|open|take in) (?:a |the |some )?(?:skills?|skill file|skills file)(?: from (?:a |the )?(?:file|friend|someone|another diablo))?$/.test(t)) return { kind: "import" };
  if (/^(?:who do i trust|who (?:can|may) (?:share|send) (?:me )?skills|(?:show |list )?(?:my )?trusted (?:diablos|senders|keys))$/.test(t)) return { kind: "who" };
  if (/^(?:what is |show |tell me )?(?:my )?(?:sharing |signing )?(?:key|key id|sharing id)$/.test(t)) return { kind: "mykey" };
  const m = /^(trust|stop trusting|untrust) (?:the key |key |sender )?([a-z0-9' ]{3,30})$/.exec(t);
  if (m) return { kind: m[1] === "trust" ? "trust" : "untrust", who: m[2].trim() };
  return null;
}
