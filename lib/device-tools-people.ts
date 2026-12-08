/** The chat tools for contacts, messages and calls. Results are short, one-time codes are hidden, and text from messages is marked as data. */
import { allowed, loadCalls, loadContacts, loadMessages, sendText } from "./people";
import { callKind, makeLookup, paymentTotals, redactCodes, searchCalls, searchContacts, searchMessages } from "../shared/people";

export type PeopleOutcome = { ok: boolean; summary: string; result?: Record<string, unknown>; error?: string };
type Args = Record<string, string | number | boolean>;
const fail = (e: string): PeopleOutcome => ({ ok: false, error: e, summary: e });
const NEED: Record<string, string> = { sms: "Messages", contacts: "Contacts", calls: "Call history" };
const need = (k: "sms" | "contacts" | "calls"): PeopleOutcome => fail(`${NEED[k]} is not allowed yet. Ask the user to open People in the menu and allow it.`);
const day = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
const DAY = 86400000;

export async function runPeopleTool(name: string, a: Args, confirm: (m: string) => Promise<boolean>, now = Date.now()): Promise<PeopleOutcome> {
  if (name === "contact_find") {
    if (!(await allowed("contacts"))) return need("contacts");
    const list = await loadContacts();
    const q = String(a.query);
    const hits = searchContacts(list, q).slice(0, 8);
    if (!hits.length) return { ok: true, result: { matches: [] }, summary: `No contact matches “${q}”` };
    return { ok: true, result: { matches: hits.map((c) => ({ name: c.name, numbers: c.numbers.map((n) => n.n), emails: c.emails })) }, summary: `Found ${hits.length} contact${hits.length === 1 ? "" : "s"}` };
  }
  if (name === "messages_search" || name === "payments_summary") {
    if (!(await allowed("sms"))) return need("sms");
    const [msgs, contacts] = await Promise.all([loadMessages(), allowed("contacts").then((y) => (y ? loadContacts() : []))]);
    const look = makeLookup(contacts);
    if (name === "payments_summary") {
      const days = Number(a.days) || 7;
      const totals = paymentTotals(msgs, now - days * DAY);
      return { ok: true, result: { days, totals, note: "A guess from bank message wording; balances and unusual wording may be missed." }, summary: totals.length ? `Added up bank alerts for ${days} days` : "No bank alerts found" };
    }
    const found = searchMessages(msgs, String(a.query ?? ""), look, { from: typeof a.from === "string" ? a.from : undefined, sinceMs: a.days ? now - Number(a.days) * DAY : undefined });
    const limit = Number(a.limit) || 10;
    const items = found.slice(0, limit).map((m) => ({ when: day(m.d), direction: m.t === 1 ? "received" : "sent", person: look(m.a) ?? m.a, text: redactCodes(m.b).slice(0, 500) }));
    return { ok: true, result: { total: found.length, shown: items.length, messages: items }, summary: found.length ? `Found ${found.length} message${found.length === 1 ? "" : "s"}` : "No messages matched" };
  }
  if (name === "calls_recent") {
    if (!(await allowed("calls"))) return need("calls");
    const [calls, contacts] = await Promise.all([loadCalls(300), allowed("contacts").then((y) => (y ? loadContacts() : []))]);
    const look = makeLookup(contacts);
    let list = searchCalls(calls, look, String(a.who ?? ""));
    if (a.missed_only === true) list = list.filter((c) => c.t === 3);
    const items = list.slice(0, Number(a.limit) || 10).map((c) => ({ when: day(c.d), kind: callKind(c.t), person: look(c.n) ?? (c.name || c.n), seconds: c.s }));
    return { ok: true, result: { calls: items }, summary: items.length ? `Found ${items.length} call${items.length === 1 ? "" : "s"}` : "No calls found" };
  }
  if (name === "text_now") {
    const { resolveRecipient } = await import("./phone-actions");
    const who = await resolveRecipient(String(a.to));
    if (!who.ok) return fail(who.error);
    const body = String(a.message);
    if (!(await confirm(`Send this text to ${who.label}${who.label !== who.number ? ` (${who.number})` : ""} now?\n\n“${body.slice(0, 300)}”`))) return fail("The user declined, so nothing was sent.");
    const r = await sendText(who.number, body);
    return r.ok ? { ok: true, result: { sent: true, to: who.label }, summary: `Sent a text to ${who.label}` } : fail(r.error ?? "The text could not be sent. Check that Diablo is allowed to send messages.");
  }
  return fail("Unknown tool.");
}
