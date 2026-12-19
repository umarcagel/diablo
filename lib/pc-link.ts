/** Talking to the paired Windows PC from the phone: finding it, searching its files, and asking which videos it has safely copied. */
import { ask, getConfig, hello } from "./link";
import type { Peer } from "../shared/link";
import type { Backed } from "../shared/free-phone";

let cached: string | null = null;

/** The paired Windows PC (the first one that answers), or null. */
export async function findPc(): Promise<Peer | null> {
  const peers = getConfig().peers;
  const first = cached ? peers.find((p) => p.pid === cached) : undefined;
  for (const p of first ? [first, ...peers.filter((x) => x !== first)] : peers) {
    const r = await hello(p);
    if (r.ok && /^windows/i.test(String(r.ver ?? ""))) { cached = p.pid; return p; }
  }
  return null;
}

export type PcHit = { k: "f" | "d" | "n"; n: string; p?: string; s?: number; m?: number; from?: string; sn?: string };

/** Searches the PC's shared files and the notes it holds. Empty when the PC is away. */
export async function searchPc(q: string): Promise<{ ok: boolean; pc: string; hits: PcHit[]; error?: string }> {
  const pc = await findPc();
  if (!pc) return { ok: false, pc: "", hits: [], error: "No PC reachable." };
  const r = await ask(pc, { op: "psearch", q: q.slice(0, 80) });
  return r.ok ? { ok: true, pc: pc.name, hits: Array.isArray(r.results) ? (r.results as PcHit[]) : [] } : { ok: false, pc: pc.name, hits: [], error: r.error };
}

/** Every copy the PC has checked for this phone (Night shift), in pages. */
export async function checkedCopies(pc: Peer): Promise<{ ok: boolean; items: Backed[]; error?: string }> {
  const items: Backed[] = [];
  let off = 0;
  for (let page = 0; page < 200; page++) {
    const r = await ask(pc, { op: "nsinfo", off });
    if (!r.ok) return { ok: false, items, error: r.error ?? "The PC did not answer." };
    items.push(...((Array.isArray(r.items) ? r.items : []) as Backed[]));
    const next = Number(r.next ?? -1);
    if (!(next > off)) break;
    off = next;
  }
  return { ok: true, items };
}

/** Asks the free local AI on the paired PC (used when no online AI can be reached). Returns the answer or null. */
export async function askPcLocal(question: string): Promise<string | null> {
  try {
    const pc = await findPc();
    if (!pc) return null;
    const r = await ask(pc, { op: "llm", messages: [{ role: "user", content: question.slice(0, 2000) }] });
    const text = r.ok ? String((r as { text?: unknown }).text ?? "").trim() : "";
    return text || null;
  } catch { return null; }
}
