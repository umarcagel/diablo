/** Contacts, text messages and calls: matching, grouping, search, backup files, bank-alert totals, one-time-code hiding. Pure logic, unit tested. */
export type PhoneNumber = { n: string; t: number };
export type Contact = { id: number; name: string; numbers: PhoneNumber[]; emails: string[] };
/** t: 1 received, 2 sent, others (drafts, failed) are shown as sent. */
export type Sms = { id: number; a: string; b: string; d: number; t: number; r: number };
/** t: 1 incoming, 2 outgoing, 3 missed, 5 rejected, 6 blocked. */
export type Call = { id: number; n: string; name: string; d: number; s: number; t: number };

export const digits = (s: string): string => s.replace(/\D+/g, "");
/** Same person's number written differently (+234 803…, 0803…) share their last 9 digits. */
export function numberKey(address: string): string {
  const d = digits(address);
  if (/[a-z]/i.test(address) && d.length < 7) return address.trim().toLowerCase(); // a sender name like "GTBank"
  return d.length >= 9 ? d.slice(-9) : d;
}

export function parseContacts(raw: string): Contact[] {
  try {
    const a = JSON.parse(raw);
    if (!Array.isArray(a)) return [];
    return a
      .filter((c) => c && typeof c.name === "string")
      .map((c) => ({ id: Number(c.id) || 0, name: c.name.trim(), numbers: Array.isArray(c.numbers) ? c.numbers.filter((x: PhoneNumber) => x && typeof x.n === "string") : [], emails: Array.isArray(c.emails) ? c.emails.filter((e: unknown) => typeof e === "string") : [] }))
      .filter((c) => c.name || c.numbers.length);
  } catch {
    return [];
  }
}
export function parseMessages(raw: string): Sms[] {
  try {
    const a = JSON.parse(raw);
    return Array.isArray(a) ? a.filter((m) => m && typeof m.b === "string" && typeof m.a === "string").map((m) => ({ id: Number(m.id) || 0, a: m.a, b: m.b, d: Number(m.d) || 0, t: Number(m.t) || 1, r: Number(m.r) || 0 })) : [];
  } catch {
    return [];
  }
}
export function parseCalls(raw: string): Call[] {
  try {
    const a = JSON.parse(raw);
    return Array.isArray(a) ? a.filter((c) => c && typeof c.n === "string").map((c) => ({ id: Number(c.id) || 0, n: c.n, name: String(c.name ?? ""), d: Number(c.d) || 0, s: Number(c.s) || 0, t: Number(c.t) || 1 })) : [];
  } catch {
    return [];
  }
}

export type Lookup = (address: string) => string | null;
export function makeLookup(contacts: Contact[]): Lookup {
  const m = new Map<string, string>();
  for (const c of contacts) for (const p of c.numbers) {
    const k = numberKey(p.n);
    if (k && !m.has(k)) m.set(k, c.name);
  }
  return (address) => m.get(numberKey(address)) ?? null;
}

export const labelFor = (address: string, look: Lookup): string => look(address) ?? address;

export function searchContacts(list: Contact[], q: string): Contact[] {
  const t = q.trim().toLowerCase();
  if (!t) return list;
  const dq = digits(t);
  return list.filter((c) => c.name.toLowerCase().includes(t) || c.emails.some((e) => e.toLowerCase().includes(t)) || (dq.length >= 3 && c.numbers.some((n) => digits(n.n).includes(dq))));
}

export type Thread = { key: string; address: string; name: string | null; last: Sms; count: number; unread: number };
export function threadsOf(msgs: Sms[], look: Lookup): Thread[] {
  const by = new Map<string, Thread>();
  for (const m of msgs) {
    const k = numberKey(m.a);
    const t = by.get(k);
    if (!t) by.set(k, { key: k, address: m.a, name: look(m.a), last: m, count: 1, unread: m.t === 1 && !m.r ? 1 : 0 });
    else {
      t.count++;
      if (m.t === 1 && !m.r) t.unread++;
      if (m.d > t.last.d) t.last = m;
    }
  }
  return [...by.values()].sort((a, b) => b.last.d - a.last.d);
}
export const messagesOfThread = (msgs: Sms[], key: string): Sms[] => msgs.filter((m) => numberKey(m.a) === key);

export function searchMessages(msgs: Sms[], q: string, look: Lookup, opts: { from?: string; sinceMs?: number } = {}): Sms[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const from = opts.from?.trim().toLowerCase();
  return msgs.filter((m) => {
    if (opts.sinceMs && m.d < opts.sinceMs) return false;
    if (from && !`${look(m.a) ?? ""} ${m.a}`.toLowerCase().includes(from)) return false;
    const hay = `${m.b} ${look(m.a) ?? ""} ${m.a}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

// ---- one-time codes: never shown to an AI ----
const CODE_WORD = /(otp|code|pin|passcode|password|verification|verify|token|cvv|one[- ]?time)/i;
export const hasCode = (body: string): boolean => CODE_WORD.test(body) && /\b\d{4,8}\b/.test(body);
/** Hides numbers of 4–8 digits in messages that look like they carry a code or PIN. */
export function redactCodes(body: string): string {
  return hasCode(body) ? body.replace(/\b\d{4,8}\b/g, "••••") : body;
}

// ---- bank alerts ----
export type Money = { kind: "in" | "out"; amount: number; currency: string };
const AMT = /(NGN|₦|N|USD|\$|GBP|£|EUR|€)\s?([\d]{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/i;
const CUR: Record<string, string> = { "₦": "NGN", N: "NGN", "$": "USD", "£": "GBP", "€": "EUR" };
/** Reads a credit or debit alert from a message sent by a named sender (a bank), or null. A guess, not accounting. */
export function parseMoney(m: Sms): Money | null {
  if (m.t !== 1 || !/[a-z]/i.test(m.a)) return null;
  const b = m.b;
  const am = AMT.exec(b);
  if (!am) return null;
  const credit = /\b(credit(?:ed)?|cr|received|deposit(?:ed)?|inflow)\b/i.test(b);
  const debit = /\b(debit(?:ed)?|dr|withdraw(?:al|n)?|purchase|payment|paid|sent|transfer(?:red)? to|pos|airtime)\b/i.test(b);
  if (credit === debit) return null;
  const amount = Number(am[2].replace(/,/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const sym = am[1].toUpperCase();
  return { kind: credit ? "in" : "out", amount, currency: CUR[sym] ?? CUR[am[1]] ?? sym };
}
export type PaymentTotals = { currency: string; in: number; out: number; countIn: number; countOut: number };
export function paymentTotals(msgs: Sms[], sinceMs: number): PaymentTotals[] {
  const by = new Map<string, PaymentTotals>();
  for (const m of msgs) {
    if (m.d < sinceMs) continue;
    const p = parseMoney(m);
    if (!p) continue;
    const t = by.get(p.currency) ?? { currency: p.currency, in: 0, out: 0, countIn: 0, countOut: 0 };
    if (p.kind === "in") {
      t.in += p.amount;
      t.countIn++;
    } else {
      t.out += p.amount;
      t.countOut++;
    }
    by.set(p.currency, t);
  }
  return [...by.values()];
}

// ---- backup files ----
const vEsc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\;");
const TEL: Record<number, string> = { 1: "HOME", 2: "CELL", 3: "WORK" };
/** One .vcf file (vCard 3.0) any phone can import. */
export function toVcf(list: Contact[]): string {
  return list
    .map((c) => {
      const lines = ["BEGIN:VCARD", "VERSION:3.0", `FN:${vEsc(c.name || c.numbers[0]?.n || "Unknown")}`, `N:${vEsc(c.name)};;;;`];
      for (const p of c.numbers) lines.push(`TEL;TYPE=${TEL[p.t] ?? "CELL"}:${p.n.replace(/[\r\n]/g, "")}`);
      for (const e of c.emails) lines.push(`EMAIL:${e.replace(/[\r\n]/g, "")}`);
      lines.push("END:VCARD");
      return lines.join("\r\n");
    })
    .join("\r\n") + "\r\n";
}

const when = (ms: number) => new Date(ms).toISOString().replace("T", " ").slice(0, 16);
export const ARCHIVE_TAG = "diablo-messages-v1";
/** The machine-readable backup: opens again in Diablo on another phone. */
export function toArchiveJson(msgs: Sms[], at = Date.now()): string {
  return JSON.stringify({ format: ARCHIVE_TAG, savedAt: at, count: msgs.length, messages: msgs.map((m) => ({ a: m.a, b: m.b, d: m.d, t: m.t })) });
}
export function parseArchive(text: string): Sms[] | null {
  try {
    const o = JSON.parse(text);
    if (!o || o.format !== ARCHIVE_TAG || !Array.isArray(o.messages)) return null;
    return parseMessages(JSON.stringify(o.messages.map((m: Sms, i: number) => ({ ...m, id: -(i + 1), r: 1 }))));
  } catch {
    return null;
  }
}
/** A readable copy, grouped by person, oldest first. */
export function toReadableText(msgs: Sms[], look: Lookup): string {
  const out: string[] = [];
  for (const t of threadsOf(msgs, look)) {
    out.push(`=== ${t.name ?? t.address}${t.name ? ` (${t.address})` : ""} ===`);
    for (const m of messagesOfThread(msgs, t.key).sort((a, b) => a.d - b.d)) out.push(`[${when(m.d)}] ${m.t === 1 ? "Them" : "Me"}: ${m.b.replace(/\s*\n\s*/g, " ")}`);
    out.push("");
  }
  return out.join("\n");
}
const csv = (s: string) => `"${s.replace(/"/g, '""')}"`;
export function toCsv(msgs: Sms[], look: Lookup): string {
  return ["date,direction,person,number,message", ...msgs.map((m) => [when(m.d), m.t === 1 ? "received" : "sent", csv(look(m.a) ?? ""), csv(m.a), csv(m.b)].join(","))].join("\n");
}

export const callKind = (t: number): string => ({ 1: "Incoming", 2: "Outgoing", 3: "Missed", 5: "Rejected", 6: "Blocked" } as Record<number, string>)[t] ?? "Call";
export function searchCalls(list: Call[], look: Lookup, q: string): Call[] {
  const t = q.trim().toLowerCase();
  if (!t) return list;
  return list.filter((c) => `${look(c.n) ?? c.name} ${c.n}`.toLowerCase().includes(t));
}
export function dayLabel(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const n = new Date(now);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(d, n)) return d.toTimeString().slice(0, 5);
  const y = new Date(now - 86400000);
  if (same(d, y)) return "Yesterday";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(d.getFullYear() !== n.getFullYear() ? { year: "numeric" } : {}) });
}
