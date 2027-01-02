import { backupGapMs, stampName, buildMemory, isBackupName, mergeKey, parseMemory, todayName, MEMORY_KEYS } from "../shared/memory-box";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
const m = buildMemory({ "diablo.notes.v1": '[{"id":"a"}]', "diablo.google.token": "SECRET", "diablo.applock.v1": "x", "diablo.brain.facts.v1": "[]" }, "A06", new Date("2026-12-20T10:00:00"));
ok(Object.keys(m.keys).length === 2 && !("diablo.google.token" in m.keys) && !("diablo.applock.v1" in m.keys), "only Diablo's own memory goes in; sign-ins and locks stay out");
ok(parseMemory(JSON.stringify(m))?.from === "A06" && parseMemory("nope") === null && parseMemory(JSON.stringify({ ...m, keys: { "diablo.google.token": "x", "diablo.notes.v1": "[]" } }))?.keys["diablo.google.token"] === undefined, "reading it back ignores unknown keys");
ok(mergeKey(null, "[1]") === "[1]" && mergeKey("[]", '[{"id":"a"}]') === '[{"id":"a"}]', "an empty device takes everything");
ok(mergeKey('[{"id":"a","t":1}]', '[{"id":"a","t":2},{"id":"b"}]') === '[{"id":"a","t":1},{"id":"b"}]', "lists join by id, this device's version wins");
ok(mergeKey("on", "off") === "on", "single values already here are kept");
ok(todayName(new Date("2026-12-20T10:00:00")) === "Diablo memory backup 2026-12-20.dmem" && isBackupName(todayName()) && !isBackupName("photo.jpg") && MEMORY_KEYS.includes("diablo.lessons.v1"), "names");
{
  const m = buildMemory({ "diablo.archive.v1.index": '{"count":2}', "diablo.archive.v1.0": "[]x", "diablo.archive.v1.1": "[]y", "diablo.other": "no" }, "phone");
  ok(Object.keys(m.keys).sort().join() === "diablo.archive.v1.0,diablo.archive.v1.1,diablo.archive.v1.index", "every archived chat chunk is in the locked backup");
  const back = parseMemory(JSON.stringify(m));
  ok(!!back && Object.keys(back.keys).length === 3, "archive chunks are accepted on restore");
}
if (bad) process.exit(1);
ok(stampName(new Date("2026-12-20T09:05:00")) === "Diablo memory backup 2026-12-20 0905.dmem" && isBackupName(stampName()), "stamp name");
ok(backupGapMs(2) === 10 * 3600_000 && backupGapMs(0) === 20 * 3600_000, "backup gap");
