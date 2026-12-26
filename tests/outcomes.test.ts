import { PAUSE_AFTER, cleanLedger, note, shouldPause, signal, weakLine, weakest, type Ledger } from "../shared/outcomes";
import { buildReport } from "../shared/daily-report";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

for (const t of ["thanks", "Thank you!", "perfect", "Great", "that's right", "Exactly.", "it worked", "oh thanks a lot", "good job"]) ok(signal(t) === "good", `good: ${t}`);
for (const t of ["that's wrong", "Wrong answer", "not what I asked", "you got it wrong", "that didn't work", "that is not right", "you misunderstood", "no, that's wrong"]) ok(signal(t) === "bad", `bad: ${t}`);
for (const t of ["thanks for the weather but also remind me to call Sam at 5", "what is the time", "no", "good morning", "wrong number is what I dialled yesterday and I want to know why that happened", "", "set an alarm"]) ok(signal(t) === null, `neither: ${t}`);

let l: Ledger = {};
const before = l;
l = note(l, "skill:morning-check", "bad"); l = note(l, "skill:morning-check", "bad");
ok(before !== l && Object.keys(before).length === 0, "the old ledger is never changed");
ok(!shouldPause(l["skill:morning-check"]), `two wrongs do not pause a skill`);
l = note(l, "skill:morning-check", "bad");
ok(l["skill:morning-check"].bad === PAUSE_AFTER && shouldPause(l["skill:morning-check"]), "three wrongs pause it");
let l2 = note(note(note(note({}, "skill:x", "good"), "skill:x", "good"), "skill:x", "bad"), "skill:x", "bad"); l2 = note(l2, "skill:x", "bad");
ok(!shouldPause(l2["skill:x"]) || l2["skill:x"].bad > l2["skill:x"].ok, "more right than wrong is never paused");
ok(!shouldPause(note(note(note(note(note({}, "skill:y", "good"), "skill:y", "good"), "skill:y", "good"), "skill:y", "bad"), "skill:y", "bad")["skill:y"]), "a skill that is mostly right is kept");

let w = note(note({}, "intent:flashlight", "bad"), "intent:flashlight", "bad"); w = note(w, "ai", "good");
ok(weakest(w).length === 1 && weakest(w)[0].key === "intent:flashlight", "the weakest list shows what is marked wrong most");
ok(/Marked wrong most: “flashlight” requests \(2 wrong, 0 right\)/.test(weakLine(w) ?? ""), "the line reads plainly");
ok(weakLine({}) === null, "nothing marked wrong, nothing said");
ok(Object.keys(cleanLedger({ a: { ok: 1, bad: 2, at: 3 }, b: 5, c: { ok: "x" } })).join() === "a", "a damaged ledger is repaired, good entries kept");

const day = new Date(2026, 11, 25);
const rep = buildReport([
  { at: day.getTime() + 1000, tool: "learning", cat: "ai", summary: "Marked right: an AI answer", ok: true },
  { at: day.getTime() + 2000, tool: "learning", cat: "ai", summary: "Marked wrong: the skill “x”", ok: false },
  { at: day.getTime() + 3000, tool: "AI", cat: "ai", summary: "Self-check: the AI's answer had a wrong sum; a correction was added.", ok: false },
] as never, day);
const text = JSON.stringify(rep);
ok(/marked 1 answer right and 1 wrong/.test(text) && /caught 1 slip/.test(text), "the daily summary mentions the marks and the caught slips");
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
