import { addSolved, bestMethod, feedback, kindOf, numbersOf, reuse, reuseReply, similar, solvedLine, type Learned, type Solved } from "../shared/solved";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) bad++; };
const Q = "A train goes 120 km at 60 km/h, then 90 km at 45 km/h. What is its average speed for the whole trip?";
const L: Learned = { question: Q, answer: "Total 210 km in 4 h.\nANSWER: 52.5", agreed: true, unsure: false, usedOwnFiles: false, method: "think+second" };

ok(similar(Q, Q.toLowerCase()) && similar(Q, "A train goes 120 km at 60 km/h then 90 km at 45 km/h. What is its average speed for the whole trip"), "same question matches");
ok(!similar(Q, Q.replace("120", "130")), "different numbers never match");
ok(!similar(Q, "What is the capital city of Peru and how old is it today"), "different question does not match");
ok(numbersOf("1,000 at 5.5% for 3") === "1000,3,5.5", "numbers");
ok(kindOf(Q) === "maths" && kindOf("Who is taller if Anna is taller than Bob and Bob is taller than Carl?") === "logic", "kind");

let r = addSolved([], L, new Date("2026-12-27T10:00:00Z"));
ok(r.id !== null && r.list.length === 1 && r.list[0].trust === 2, "agreed answer is kept at trust 2");
ok(reuse(r.list, Q)?.answer.includes("52.5") === true && /second AI agreed/.test(reuseReply(r.list[0])), "reused next time");
const single = addSolved([], { ...L, agreed: false }).list;
ok(single[0].trust === 1 && reuse(single, Q) === null, "single-AI answer is kept but not reused yet");
const thanked = feedback(single, single[0].id, "good");
ok(thanked[0].trust === 2 && reuse(thanked, Q) !== null, "thanks promotes it");
const wrong = feedback(r.list, r.list[0].id, "bad");
ok(wrong.length === 1 && wrong[0].bad === true && reuse(wrong, Q) === null, "wrong is marked, kept, never reused");
ok(addSolved(wrong, L).list.length === 2, "a fresh answer can replace a wrong one");
ok(addSolved([], { ...L, unsure: true }).id === null, "unsure is not kept");
ok(addSolved([], { ...L, usedOwnFiles: true }).id === null, "answers built on your own files are not kept");
ok(addSolved([], { ...L, question: "What is the price of 3 apples today if each costs 12 dollars in the shop?" }).id === null, "time-sensitive is not kept");
ok(addSolved(r.list, { ...L, agreed: false }).list.length === 1, "same question twice keeps one entry");
const many: Solved[] = [...r.list, { ...r.list[0], id: "z", question: "other 5 7 puzzle question about the farmer and sheep", trust: 2, method: "think" }];
ok(bestMethod(many, "maths") === "think+second" && bestMethod(many, "reading") === null, "best method by kind");
ok(/1 checked/.test(solvedLine(r.list)) && /1 you marked wrong/.test(solvedLine(wrong)) && solvedLine([]) === "", "summary line");
process.exit(bad ? 1 : 0);
