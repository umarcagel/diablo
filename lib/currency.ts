/** Exchange rates: refreshed when online (at most every 12 h), used offline with the date shown. */
import { convertCurrency, money } from "../shared/currency";
import { kv } from "./storage";

const KEY = "diablo.rates.v1";
type Cache = { at: number; rates: Record<string, number> };

async function load(): Promise<Cache | null> {
  try {
    const raw = await kv.getItem(KEY);
    return raw ? (JSON.parse(raw) as Cache) : null;
  } catch {
    return null;
  }
}

/** Best effort: never throws, never blocks the app for long. */
export async function refreshRates(force = false): Promise<void> {
  try {
    const cur = await load();
    if (!force && cur && Date.now() - cur.at < 12 * 3600_000) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    const res = await fetch("https://open.er-api.com/v6/latest/USD", { signal: ctl.signal });
    clearTimeout(timer);
    if (!res.ok) return;
    const json = (await res.json()) as { rates?: Record<string, number> };
    if (json.rates && typeof json.rates.EUR === "number") await kv.setItem(KEY, JSON.stringify({ at: Date.now(), rates: json.rates }));
  } catch {
    /* offline: keep the old rates */
  }
}

export async function convertWithSavedRates(amount: number, from: string, to: string): Promise<string | null> {
  let c = await load();
  if (!c) {
    await refreshRates(true);
    c = await load();
  }
  if (!c) return "I need internet once to download exchange rates. After that I can convert offline.";
  const out = convertCurrency(amount, from, to, c.rates);
  if (out === null) return null;
  const date = new Date(c.at).toISOString().slice(0, 10);
  return `${money(amount)} ${from} is about ${money(out)} ${to}, using rates from ${date}.`;
}
