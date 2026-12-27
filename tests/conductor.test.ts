import { chooseEffort, rateFor } from "../shared/conductor";
import { HARD_TASKS, type HardRun } from "../shared/hard-bench";
import type { Solved } from "../shared/solved";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) bad++; };
const ids = (g: string) => HARD_TASKS.filter((t) => t.group === g).map((t) => t.id);
const run = (miss: Record<string, string[]>): HardRun => ({ at: "2026-12-27T10:00:00Z", version: "1", provider: "a", total: HARD_TASKS.length, results: ["plain", "careful", "think", "second"].map((id) => ({ id, passed: 0, total: HARD_TASKS.length, errors: 0, misses: miss[id] ?? [] })) });
const base = { hard: true, providers: 2, autoThink: true, autoSecond: true, solved: [] as Solved[] };
const MQ = "A train goes 120 km at 60 km/h, then 90 km at 45 km/h. What is its average speed for the whole trip?";

ok(chooseEffort({ ...base, question: "hi", hard: false, history: [] }).level === "normal", "not hard = normal");
ok(chooseEffort({ ...base, question: MQ, autoThink: false, history: [] }).level === "normal", "off = normal");
ok(chooseEffort({ ...base, question: MQ, history: [] }).level === "second", "no test yet, two keys = careful way");
ok(chooseEffort({ ...base, question: MQ, providers: 1, history: [] }).level === "think", "no test yet, one key = think");
ok(chooseEffort({ ...base, question: MQ, autoSecond: false, history: [] }).level === "think", "second off = think");

const m = ids("maths");
ok(rateFor(run({ plain: m.slice(0, 5) }), "plain", "maths") === 0.5 && rateFor(run({}), "plain", "logic") === 1 && rateFor(run({}), "nope", "maths") === null, "rates per kind");
// plain is perfect on maths: save the cost
ok(chooseEffort({ ...base, question: MQ, history: [run({ think: m.slice(0, 1) })] }).level === "normal", "plain as good as thinking: normal");
// plain weak, second clearly better
const weak = run({ plain: m.slice(0, 5), careful: m.slice(0, 4), think: m.slice(0, 4), second: m.slice(0, 1) });
const c1 = chooseEffort({ ...base, question: MQ, history: [weak] });
ok(c1.level === "second" && /second AI/.test(c1.why), `second wins when it lifts the score (${c1.level})`);
// second not better
const same = run({ plain: m.slice(0, 5), careful: m.slice(0, 4), think: m.slice(0, 2), second: m.slice(0, 2) });
ok(chooseEffort({ ...base, question: MQ, history: [same] }).level === "think", "second not better: think");
ok(chooseEffort({ ...base, question: MQ, providers: 1, history: [weak] }).level === "think", "one key never second");
// solved methods break the tie when there is no test
const s: Solved[] = [{ id: "1", at: "x", question: MQ, answer: "a", kind: "maths", method: "think", trust: 2 }];
ok(chooseEffort({ ...base, question: MQ, solved: s, history: [] }).level === "think", "past results guide the choice");
process.exit(bad ? 1 : 0);
