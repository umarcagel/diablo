/** Currency words and conversion maths. Rates come from lib/currency.ts (fetched when online, cached for offline). */

const WORDS: Record<string, string> = {
  dollar: "USD", dollars: "USD", usd: "USD", bucks: "USD", naira: "NGN", ngn: "NGN", euro: "EUR", euros: "EUR", eur: "EUR",
  sterling: "GBP", gbp: "GBP", "british pounds": "GBP", "pound sterling": "GBP", cedi: "GHS", cedis: "GHS", ghs: "GHS",
  rand: "ZAR", zar: "ZAR", yen: "JPY", jpy: "JPY", rupee: "INR", rupees: "INR", inr: "INR", yuan: "CNY", cny: "CNY", rmb: "CNY",
  "kenyan shillings": "KES", kes: "KES", cad: "CAD", aud: "AUD", "canadian dollars": "CAD", "australian dollars": "AUD",
  franc: "CHF", francs: "CHF", chf: "CHF", dirham: "AED", dirhams: "AED", aed: "AED", riyal: "SAR", riyals: "SAR", sar: "SAR",
  "cfa": "XOF", xof: "XOF", cny_: "CNY",
};
export const CURRENCY_WORDS = Object.keys(WORDS).sort((a, b) => b.length - a.length);

export function currencyCode(word: string): string | null {
  return WORDS[word.toLowerCase().trim()] ?? null;
}

export function convertCurrency(amount: number, from: string, to: string, rates: Record<string, number>): number | null {
  const a = from === "USD" ? 1 : rates[from];
  const b = to === "USD" ? 1 : rates[to];
  if (!a || !b) return null;
  return (amount / a) * b;
}

export function money(n: number): string {
  return n >= 100 ? Math.round(n).toLocaleString("en-US") : n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}
