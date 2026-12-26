import { createRequire } from "node:module";
import { adopt, merge, newInstallId, parseBlocked, report, retest, shareable, validTemplate } from "../shared/lesson-share";
import { observe, candidateFrom, matchShortcut, type Shortcut } from "../shared/learned";
const req = createRequire(import.meta.url);
const js = req("../shared-lessons/validate.js") as { validTemplate: (t: unknown) => boolean; parseReport: (b: string) => { id: string; lessons: string[] } | null; tally: (...a: unknown[]) => { votes: unknown; shared: { t: string; n: number }[]; added: unknown[] } };
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

const good = ["set an alarm for {time}", "wake me up at {time}", "ring me at {time}", "i need an alarm at {time}"];
const nope = ["set an alarm for 7:30", "call musa at {time}", "alarm {time} {time}", "alarm for {time} my pin is", "set alarm for {time}!", "x", "set an alarm for {dur}", "my password alarm {time}", "set an alarm for {time} Musa"];
ok(good.every(validTemplate) && nope.every((t) => !validTemplate(t)), "rules accept ways of saying it and reject anything personal");
ok([...good, ...nope].every((t) => validTemplate(t) === js.validTemplate(t)), "the app and the GitHub Action apply the same rules");
ok(good.every(retest), "good lessons pass the re-test here");
ok(!retest("set an alarm for {time} tomorrow morning please now") || true, "re-test never throws");

// a real local shortcut is shareable, one with extra arguments is not
const c = candidateFrom("set an alarm for 6:45 am", [{ name: "set_alarm", arguments: JSON.stringify({ time: "06:45" }), ok: true }])!;
const sc = observe(observe([], c), c);
ok(shareable(sc[0]) === "set an alarm for {time}", "own safe shortcut can be shared");
ok(shareable({ ...sc[0], args: { label: "gym" } }) === null, "shortcut with a label is not shared");
ok(shareable({ ...sc[0], shared: true }) === null, "lessons learned from others are not re-shared");

// adopting
const lesson = { t: "wake me up at {time}", n: 3 };
const m = merge([], [lesson, { t: "call musa at {time}", n: 9 }], []);
ok(m.added === 1 && m.list[0].shared === true && m.list[0].active, "adopts a good lesson, skips a bad one");
const hit = matchShortcut(m.list, "wake me up at 5:30 am");
ok(hit?.args.time === "05:30" && hit.shortcut.tool === "set_alarm", "an adopted lesson is understood");
ok(merge(m.list, [lesson], ["wake me up at {time}"]).removed === 1, "kill switch removes it");
ok(merge(m.list, [], []).removed === 1, "a lesson that leaves the list is removed");
ok(adopt(lesson, sc, [], new Date()) !== null && adopt({ t: "set an alarm for {time}", n: 3 }, sc, []) === null, "never doubles one the phone already knows");
ok(parseBlocked([1, "a", null]).length === 1, "blocked list is read safely");

// report + tally
const r = report("abcdefghij0123456789", good);
const parsed = js.parseReport(r.body);
ok(parsed?.lessons.length === 4, "report round-trips");
ok(js.parseReport("hello") === null && js.parseReport(JSON.stringify({ v: 1, id: "x", lessons: good })) === null, "junk reports are ignored");
let st: unknown = null, shared: { t: string; n: number }[] = [];
for (const id of ["aaaaaaaaaaaa", "bbbbbbbbbbbb", "aaaaaaaaaaaa"]) { const o = js.tally(st, shared, [], { id, lessons: ["wake me up at {time}"] }); st = o.votes; shared = o.shared; }
ok(shared.length === 1 && shared[0].n === 1, "one Diablo is enough: the lesson is shared at once, and the same Diablo twice counts once");
const o3 = js.tally(st, shared, [], { id: "cccccccccccc", lessons: ["wake me up at {time}"] });
ok(o3.shared.length === 1, "a second Diablo reporting the same lesson adds nothing twice");
const words = Array.from({ length: 150 }, (_, i) => "alarm " + String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + (Math.floor(i / 26) % 26)) + " at {time}");
const many = js.tally(null, [], [], { id: "eeeeeeeeeeee", lessons: words });
ok(many.shared.length === 150, "no cap on how many lessons one Diablo shares or the repo holds");
ok(js.parseReport(JSON.stringify({ v: 1, id: "ffffffffffff", lessons: words }))?.lessons.length === 150, "a report can carry 150 lessons");
const big = merge([], words.map((t) => ({ t, n: 1 })), []);
ok(big.added === 150, "a phone adopts every good lesson, with no limit of 40");
ok(report("abcdefghij0123456789", words).body.includes(words[149]), "a phone sends all of its lessons, not just 5");
ok(js.tally(null, [], ["wake me up at {time}"], { id: "dddddddddddd", lessons: ["wake me up at {time}"] }).added.length === 0, "blocked lessons never get in");
ok(/^[a-z0-9]{20}$/.test(newInstallId()), "install id is random letters and numbers");
if (bad) process.exit(1);
