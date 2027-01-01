/**
 * Offline helpers: questions asked while the AI is unreachable are saved and answered later, and
 * answers to plain questions are remembered so a repeat can still be answered offline.
 */
import { kv } from "./storage";

const PENDING_KEY = "diablo.pending.v1";
const CACHE_KEY = "diablo.answers.v1";
const MAX_PENDING = 1_000_000_000;
const MAX_CACHE = 50;
const MAX_AGE_MS = 24 * 3600_000;
const MAX_TRIES = 4;

export type Pending = { id: string; text: string; at: number; tries: number };
type Cached = { q: string; answer: string; at: number };

async function read<T>(key: string): Promise<T[]> {
  try {
    const raw = await kv.getItem(key);
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

async function write(key: string, v: unknown): Promise<void> {
  try {
    await kv.setItem(key, JSON.stringify(v));
  } catch {
    /* best effort */
  }
}

export const normalizeQuestion = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

export async function enqueueQuestion(text: string, prior?: Pending | null): Promise<"saved" | "full"> {
  if (prior && normalizeQuestion(prior.text) === normalizeQuestion(text)) {
    if (prior.tries + 1 > MAX_TRIES || Date.now() - prior.at > MAX_AGE_MS) return "saved";
    const rest = await read<Pending>(PENDING_KEY);
    await write(PENDING_KEY, [{ ...prior, tries: prior.tries + 1 }, ...rest].slice(0, MAX_PENDING));
    return "saved";
  }
  const q = normalizeQuestion(text);
  const list = (await read<Pending>(PENDING_KEY)).filter((p) => Date.now() - p.at < MAX_AGE_MS);
  const i = list.findIndex((p) => normalizeQuestion(p.text) === q);
  if (i >= 0) {
    list[i] = { ...list[i], tries: list[i].tries + 1 };
    if (list[i].tries > MAX_TRIES) list.splice(i, 1);
    await write(PENDING_KEY, list);
    return "saved";
  }
  if (list.length >= MAX_PENDING) return "full";
  list.push({ id: `p_${Date.now().toString(36)}`, text: text.trim(), at: Date.now(), tries: 0 });
  await write(PENDING_KEY, list);
  return "saved";
}

export async function pendingCount(): Promise<number> {
  return (await read<Pending>(PENDING_KEY)).filter((p) => Date.now() - p.at < MAX_AGE_MS).length;
}

/** Takes the oldest saved question out of the queue (it is saved again if it fails again). */
export async function takePending(): Promise<Pending | null> {
  const list = (await read<Pending>(PENDING_KEY)).filter((p) => Date.now() - p.at < MAX_AGE_MS);
  const first = list.shift();
  await write(PENDING_KEY, list);
  return first ?? null;
}

export async function restorePending(p: Pending): Promise<void> {
  const list = await read<Pending>(PENDING_KEY);
  if (p.tries >= MAX_TRIES) return;
  await write(PENDING_KEY, [{ ...p, tries: p.tries + 1 }, ...list].slice(0, MAX_PENDING));
}

export async function cacheAnswer(question: string, answer: string): Promise<void> {
  const q = normalizeQuestion(question);
  if (q.length < 6 || q.length > 120 || answer.length > 1500) return;
  const list = (await read<Cached>(CACHE_KEY)).filter((c) => c.q !== q);
  list.push({ q, answer, at: Date.now() });
  await write(CACHE_KEY, list.slice(-MAX_CACHE));
}

export async function cachedAnswer(question: string): Promise<{ answer: string; date: string } | null> {
  const q = normalizeQuestion(question);
  const hit = (await read<Cached>(CACHE_KEY)).find((c) => c.q === q);
  return hit ? { answer: hit.answer, date: new Date(hit.at).toISOString().slice(0, 10) } : null;
}

/** A quick, cheap check that the internet is reachable. */
export async function isOnline(): Promise<boolean> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4000);
    const res = await fetch("https://clients3.google.com/generate_204", { method: "GET", signal: ctl.signal });
    clearTimeout(timer);
    return res.status === 204 || res.ok;
  } catch {
    return false;
  }
}

/** The person asked the same question again themselves, so the saved copy is dropped (it would answer it a second time). */
export async function dropPendingQuestion(text: string): Promise<void> {
  const q = normalizeQuestion(text);
  if (!q) return;
  const list = await read<Pending>(PENDING_KEY);
  const rest = list.filter((p) => normalizeQuestion(p.text) !== q);
  if (rest.length !== list.length) await write(PENDING_KEY, rest);
}
