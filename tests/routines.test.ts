import { candidates, episodes, nameFor, nextOffer, offerText, parseCommand, save } from "../shared/brain/routines";
import { record, type HabitEvent } from "../shared/brain/habits";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
const at = (d: number, h: number, m = 0) => new Date(2026, 11, 1 + d, h, m);
let ev: HabitEvent[] = [];
for (let d = 0; d < 4; d++) {
  ev = record(ev, "read my task list", at(d, 7, 10 + d));
  ev = record(ev, "ring my other phone", at(d, 7, 12 + d));
  ev = record(ev, "send the last note to my pc", at(d, 7, 14 + d));
}
ev = record(ev, "play something relaxing", at(1, 21));
ok(episodes(ev).length === 5, "conversation stretches are split at pauses");
const cs = candidates(ev);
ok(cs.length === 1 && cs[0].keys.length === 3 && cs[0].days === 4, "the same three steps on four days make one routine (longest kept)");
ok(cs[0].steps[0] === "read my task list" && /^1\) read my task list/.test(offerText(cs[0]).split("in a row: ")[1]), "the steps are kept in order");
const solo = [...ev.slice(0, 2), ...ev.slice(3, 5)];
ok(candidates(solo).length === 0, "two days are not enough");
const r = save([], cs[0], 1);
ok(r.routine.name === "morning routine" && nameFor(cs[0], r.list) === "morning routine 2", "named by time of day, unique");
ok(nextOffer(ev, r.list, {}, Date.now()) === null, "saved routines are not offered again");
ok(nextOffer(ev, [], {}, Date.now())?.key === cs[0].key && nextOffer(ev, [], { [cs[0].key]: Math.floor(Date.now() / 86400000) }, Date.now()) === null, "offered once a day");
ok(parseCommand(r.list, "run my morning routine")?.kind === "run" && parseCommand(r.list, "Morning routine")?.kind === "run" && parseCommand(r.list, "do the morning routine!")?.kind === "run", "it understands several ways to start it");
ok(parseCommand(r.list, "what routines do I have")?.kind === "list" && parseCommand(r.list, "delete my morning routine")?.kind === "delete", "list and delete");
ok(parseCommand(r.list, "run my evening routine")?.kind === "unknown" && parseCommand(r.list, "what is my daily routine like") === null && parseCommand(r.list, "set an alarm") === null, "unknown names are said so; ordinary sentences are left alone");
if (bad) process.exit(1);
