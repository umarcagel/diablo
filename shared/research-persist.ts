import { makeOffer, type Offer } from "./research";

const VERSION = 1;
const MAX = 200;

export function serializeOffers(offers: Offer[]): string {
  return JSON.stringify({ v: VERSION, offers: offers.slice(-MAX) });
}

/** Reads saved prices back. Anything unreadable gives an empty list, never an error; every entry is rebuilt through makeOffer so odd data cannot get in. */
export function parseStoredOffers(raw: string | null | undefined): Offer[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as { v?: number; offers?: unknown };
    if (!v || v.v !== VERSION || !Array.isArray(v.offers)) return [];
    const out: Offer[] = [];
    for (const o of v.offers.slice(0, MAX) as Record<string, unknown>[]) {
      if (!o || typeof o !== "object") continue;
      const readAt = typeof o.readAt === "string" && !Number.isNaN(new Date(o.readAt).getTime()) ? o.readAt : new Date(0).toISOString();
      const pageUrl = typeof o.pageUrl === "string" && /^https?:\/\//i.test(o.pageUrl) ? o.pageUrl : "https://invalid.example/";
      const url = typeof o.url === "string" && /^https?:\/\//i.test(o.url) ? o.url : pageUrl;
      const made = makeOffer({ title: o.title, price: o.price, currency: o.currency, priceText: o.priceText, availability: o.availability, seller: o.seller, url, source: o.source }, { url: pageUrl, readAt });
      if (made) out.push(made);
    }
    return out;
  } catch {
    return [];
  }
}
