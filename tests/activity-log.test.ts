import { addEntries, activityDays, activitySize, clearActivityBefore, exportActivity, importActivity, loadActivity } from "../lib/activity";
import { alertFor, BIG_BYTES, cleanEntry, dayOf, daysToClear, diffQueue, matches, parseClearCommand, DAY_MS } from "../shared/activity-log";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
const mem = () => { const m = new Map<string, string>(); return { m, kv: { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v), removeItem: async (k: string) => void m.delete(k) } }; };
const NOW = Date.parse("2026-12-21T12:00:00Z");
const at = (daysAgo: number, h = 10) => new Date(NOW - daysAgo * DAY_MS + (h - 12) * 3_600_000).toISOString();

(async () => {
  // storage: no limit, kept until cleared
  const { m, kv } = mem();
  const many = Array.from({ length: 1500 }, (_, i) => ({ at: at(i % 3), tool: "send", summary: `Sent file ${i}`, cat: "file" as const }));
  await addEntries(kv, many, new Date(NOW));
  ok((await activitySize(kv)).entries === 1500, "keeps every entry (1500, far above the old 200)");
  ok((await loadActivity(kv, "all")).length === 1500, "all of them can be read back");
  await addEntries(kv, [{ at: at(45), tool: "old", summary: "Something 45 days ago" }, { at: at(31), tool: "old", summary: "31 days ago" }], new Date(NOW));
  ok((await loadActivity(kv, 30, NOW)).length === 1500, "the last 30 days load by default");
  ok((await loadActivity(kv, "all", NOW)).length === 1502, "older entries are still kept until cleared");
  ok((await activityDays(kv))[0] === "2026-12-21" && (await activityDays(kv)).length === 5, "days listed newest first");
  // two writes at once never lose one
  const { kv: k2 } = mem();
  await Promise.all(Array.from({ length: 40 }, (_, i) => addEntries(k2, [{ at: at(0), tool: "t", summary: `entry ${i}` }], new Date(NOW))));
  ok((await activitySize(k2)).entries === 40, "40 writes at the same moment: none lost");
  // clearing
  ok((await clearActivityBefore(kv, { keepDays: 30 }, NOW)) === 2 && (await activitySize(kv)).entries === 1500, "clear all but the last 30 days");
  await addEntries(kv, [{ at: at(10), tool: "x", summary: "ten days ago" }], new Date(NOW));
  const gone = await clearActivityBefore(kv, { keepDays: 7 }, NOW);
  ok(gone === 1 && (await loadActivity(kv, "all", NOW)).length === 1500, "clear all but the last 7 days removes only older days");
  ok((await clearActivityBefore(kv, { keepDays: 0 }, NOW)) === 1500 && (await activitySize(kv)).entries === 0 && ![...m.keys()].some((k) => k.startsWith("diablo.act2.2026")), "clear all removes everything");
  // old list is moved in, once
  const { m: m3, kv: k3 } = mem();
  m3.set("diablo.activity.v1", JSON.stringify([{ at: at(1), tool: "set_alarm", where: "device", ok: true, summary: "Set an alarm" }]));
  ok((await loadActivity(k3, "all", NOW)).length === 1 && !m3.has("diablo.activity.v1"), "the old 200-entry list is moved into the new log");
  // backup round trip merges, never overwrites
  const { kv: a } = mem(); const { kv: b } = mem();
  await addEntries(a, [{ at: at(2), tool: "t", summary: "from phone A" }], new Date(NOW));
  await addEntries(b, [{ at: at(2), tool: "t", summary: "already on B" }, { at: at(5), tool: "t", summary: "day only on B" }], new Date(NOW));
  const added = await importActivity(b, await exportActivity(a));
  ok(added === 0 && (await loadActivity(b, "all", NOW)).length === 2, "restoring keeps days already there");
  const { kv: c } = mem();
  ok((await importActivity(c, await exportActivity(a))) === 1 && (await loadActivity(c, "all", NOW))[0].summary === "from phone A", "a new phone gets the whole history from the backup");

  // pure rules
  ok(cleanEntry({ summary: "   " }) === null && cleanEntry({ summary: "x".repeat(900) })!.summary.length === 300, "empty entries dropped, long ones bounded");
  const days = ["2026-12-21", "2026-12-20", "2026-12-15", "2026-12-14", "2026-11-01"];
  ok(JSON.stringify(daysToClear(days, { keepDays: 7 }, NOW)) === JSON.stringify(["2026-12-14", "2026-11-01"]), "keep 7 days = today and the 6 days before");
  ok(daysToClear(days, { keepDays: 0 }, NOW).length === 5, "keep 0 = everything");
  const pc = parseClearCommand;
  ok(pc("clear activity except the last 7 days")?.keepDays === 7 && pc("Clear my activity log older than 30 days")?.keepDays === 30 && pc("keep only the last 30 days of activity")?.keepDays === 30, "clear commands with a number of days");
  ok(pc("clear all activity")?.keepDays === 0 && pc("please clear my activity log")?.keepDays === 0, "clear everything commands");
  ok(pc("what did I do today") === null && pc("clear my notes") === null && pc("clear activity except") === null && pc("show my activity") === null, "other sentences are not clear commands");
  ok(matches({ at: at(0), tool: "send", ok: false, where: "device", summary: "Could not send a.pdf", cat: "file" }, "pdf", "Failed") && !matches({ at: at(0), tool: "send", ok: true, where: "device", summary: "x", cat: "file" }, "", "Failed"), "search and the Failed filter");
  // alert
  const base = { loadMs: 50, entries: 5000, now: NOW };
  ok(alertFor({ ...base, bytes: 1_000_000, last: null }) === null, "a small fast log never alerts");
  ok(alertFor({ ...base, bytes: BIG_BYTES + 1, last: null })?.reason === "big", "a big log alerts");
  ok(alertFor({ ...base, bytes: 1_000_000, loadMs: 2500, last: null })?.reason === "slow", "a slow log alerts");
  ok(alertFor({ ...base, bytes: BIG_BYTES + 1, last: { at: NOW - 3_600_000, bytes: BIG_BYTES } }) === null, "never twice in a day");
  ok(alertFor({ ...base, bytes: BIG_BYTES + 1, last: { at: NOW - 2 * DAY_MS, bytes: BIG_BYTES } }) === null, "after 2 days, still the same size: quiet");
  ok(alertFor({ ...base, bytes: BIG_BYTES * 2, last: { at: NOW - 2 * DAY_MS, bytes: BIG_BYTES } })?.reason === "big", "after 2 days but grown by half: speaks up");
  ok(alertFor({ ...base, bytes: BIG_BYTES + 1, last: { at: NOW - 4 * DAY_MS, bytes: BIG_BYTES } })?.reason === "big", "after 3+ days still big: reminds");
  ok(/clear activity except the last 7 days/.test(alertFor({ ...base, bytes: BIG_BYTES + 1, last: null })!.text), "the alert says how to clear");
  // send list
  const q = (id: string, state: string, tries = 0) => ({ id, pid: "p", title: `${id}.pdf`, size: 10, state, tries });
  let d = diffQueue({}, [q("a", "waiting"), q("b", "sending")]);
  ok(d.events.length === 0, "new items waiting: nothing to log yet");
  d = diffQueue(d.next, [q("b", "sending")]);
  ok(d.events.length === 1 && d.events[0].kind === "sent" && d.events[0].title === "a.pdf", "an item that left the list was delivered");
  d = diffQueue(d.next, [q("b", "failed", 1)]);
  ok(d.events[0]?.kind === "failed", "a failure is logged");
  d = diffQueue(d.next, [q("b", "failed", 1)]);
  ok(d.events.length === 0, "the same failure is not logged again");
  d = diffQueue(d.next, [], ["b"]);
  ok(d.events[0]?.kind === "gone", "an item the person removed is not reported as delivered");
  ok(dayOf("2026-12-21T23:30:00Z") === "2026-12-21", "day of an entry");
  // nothing can send a file or item without going through the logged functions in lib/link.ts
  const { readdirSync, readFileSync, statSync } = await import("node:fs");
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = `${d}/${f}`; return statSync(p).isDirectory() ? (f === "node_modules" ? [] : walk(p)) : /\.(ts|tsx)$/.test(p) ? [p] : []; });
  const raw = [...walk("lib"), ...walk("components"), ...walk("app")].filter((f) => /queueFile\(|outboxAdd\(|queueItem\(/.test(readFileSync(f, "utf8")));
  ok(raw.every((f) => f === "lib/link.ts"), `only lib/link.ts talks to the send queue directly (${raw.join(", ") || "none"})`);
  if (bad) process.exit(1);
})();
