import { record, resolve, score, scoreLine, suggest, type Context, type Prediction } from "../shared/anticipate";
import { recordUse } from "../shared/usage";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m);

let events: ReturnType<typeof recordUse> = [];
for (const d of [1, 2, 3, 4, 5]) events = recordUse(events, "files", at(d, 20, 5));
const ctx: Context = { events, tasks: [], notes: [] };
const now = at(8, 20, 10);
let s = suggest(ctx, [], now);
ok(!!s && s.kind === "usual" && /Files/.test(s.text), "suggests the usual screen around its time");
ok(suggest(ctx, [], at(8, 9, 0)) === null, "stays quiet at other times");
ok(suggest({ ...ctx, events: recordUse(events, "files", at(8, 20, 1)) }, [], now) === null, "stays quiet if already opened today");

let log = record([], s!, now.getTime());
ok(suggest(ctx, log, new Date(now.getTime() + 3_600_000)) === null, "not again within three hours");
const later = at(9, 20, 10);
ok(suggest(ctx, log, later)?.kind === "usual", "tomorrow again");

const hit = resolve(log, { ...ctx, events: recordUse(events, "files", at(8, 20, 30)) }, at(8, 21, 30).getTime());
ok(hit[0].result === "hit", "opened within 45 minutes is a hit");
const miss = resolve(log, ctx, at(8, 21, 30).getTime());
ok(miss[0].result === "miss", "not opened is a miss");
ok(resolve(log, ctx, at(8, 20, 20).getTime()) === log, "too early to judge");
ok(scoreLine(score(hit, at(9, 8).getTime()))?.includes("1 times out of 1") === true, "score line");

// a screen that keeps missing is switched off
const misses: Prediction[] = [1, 2, 3, 4, 5].map((d) => ({ id: "x" + d, kind: "usual", ref: "files", at: at(d, 3).getTime(), result: "miss" as const }));
ok(suggest(ctx, misses, at(8, 20, 10)) === null, "stops asking when it keeps being wrong");

// tasks first
const t = suggest({ ...ctx, tasks: [{ id: "a", title: "Pay the school fees", dueDate: "2026-12-08" }] }, [], now);
ok(t?.kind === "task" && /is due today/.test(t.text), "due task comes first");
const done = resolve(record([], t!, now.getTime()), { ...ctx, tasks: [{ id: "a", title: "x", done: true }] }, now.getTime() + 1000);
ok(done[0].result === "hit", "finishing the task is a hit");

// unfinished note
let ev2 = events; for (const d of [3, 4, 5]) ev2 = recordUse(ev2, "notes", at(d, 7));
const n = suggest({ events: ev2.filter((e) => e.k === "notes"), tasks: [], notes: [{ id: "n1", title: "Solar quote", updatedAt: at(4, 12).getTime() }] }, [], at(8, 12));
ok(n?.kind === "note", "unfinished note");

// a routine Diablo wrote is offered near its usual time, and counts as a hit when it is run
const rctx: Context = { events: [], tasks: [], notes: [], routines: [{ key: "r-morning-routine", name: "morning routine", minute: 7 * 60 + 10, steps: ["read my tasks", "ring my other phone"] }] };
const rs = suggest(rctx, [], at(8, 7, 20));
ok(rs?.kind === "routine" && /run my morning routine/.test(rs.text), "offers a routine near its usual time");
ok(suggest({ ...rctx, routines: [{ ...rctx.routines![0], off: true }] }, [], at(8, 7, 20)) === null, "a paused routine is never offered");
const rl = record([], rs!, at(8, 7, 20).getTime());
ok(resolve(rl, { ...rctx, events: recordUse([], "r-morning-routine", at(8, 7, 40)) }, at(8, 8, 30).getTime())[0].result === "hit", "running the routine is a hit");
if (bad) process.exit(1);
