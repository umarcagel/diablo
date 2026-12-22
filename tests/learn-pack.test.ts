import { CATALOGUE } from "../shared/intent";
import { emptyPack, hasContent, learnedLine, makePack, mergePack, packKey, parsePack } from "../shared/learn-pack";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

const id = CATALOGUE[0].id;
const r1 = { name: "morning routine", steps: ["read my tasks", "what is the weather"], keys: ["a", "b"], at: 5 };

// parsePack drops anything personal or oversized and never throws
const p = parsePack({ phrases: [{ id, say: "got any idea what time" }, { id, say: "call 0801234567 now" }, { id: "nope", say: "some words here" }], blocked: ["a>b", 5, "x".repeat(300)], routines: [r1, { name: "bad", steps: ["call mum 0801", "x y"], keys: [] }, { name: "one", steps: ["only step"], keys: [] }], gone: ["r-old", 3] });
ok(p.phrases.length === 1, "only plain known phrasings are kept");
ok(p.blocked.length === 1 && p.blocked[0] === "a>b", "only short corrections are kept");
ok(p.routines.length === 1 && p.routines[0].name === "morning routine", "routines with numbers or one step are dropped");
ok(p.gone.length === 1, "removals are kept");
ok(parsePack({ skills: "x" }).skills.length === 0 && !hasContent(parsePack("junk")) && !hasContent(parsePack(null)) && !hasContent(parsePack({ phrases: "x" })), "junk gives an empty pack");

// merging
const mine = makePack([], [], [], [], 1);
const m = mergePack(mine, p);
ok(m.newPhrases === 1 && m.newBlocked === 1 && m.newRoutines.length === 1, "everything new is added");
ok(learnedLine(m, "Galaxy A13")?.includes("Galaxy A13") === true, "the chat line names the device");
const again = mergePack(m.pack, p);
ok(learnedLine(again, "x") === null, "the same pack again changes nothing and says nothing");

// local settings win, and a paused routine stays paused
const paused = { ...m.pack, routines: [{ ...r1, off: true, minute: 400 }] };
const keep = mergePack(paused, parsePack({ routines: [{ ...r1, minute: 1 }] }));
ok(keep.pack.routines.length === 1 && keep.pack.routines[0].off === true && keep.pack.routines[0].minute === 400, "own pause and time are kept");

// deletions travel
const del = mergePack(m.pack, parsePack({ gone: ["r-morning-routine"] }));
ok(del.pack.routines.length === 0 && del.removed.length === 1, "a routine removed on another device is removed here");
ok(mergePack(del.pack, p).newRoutines.length === 0, "and is not brought back by an older copy");

// the key only changes when content does
ok(packKey(emptyPack()) === packKey(parsePack({ at: 99 })), "time alone does not count as a change");
ok(packKey(m.pack) !== packKey(emptyPack()), "content does");
// limits
const many = parsePack({ routines: Array.from({ length: 50 }, (_, i) => ({ name: `routine ${i}`, steps: ["read my tasks", "tell me the time"], keys: [] })) });
ok(many.routines.length === 30, "at most 30 routines are read");
ok(mergePack(mine, many).pack.routines.length <= 20, "at most 20 routines are kept");
process.exit(bad ? 1 : 0);
