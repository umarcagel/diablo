import { addLesson, dropLesson, lessonLines, parseLessons } from "../shared/lessons";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
let l = addLesson([], { id: "a", at: 1, said: "set alarm 3:40", wrong: "3:40 pm", right: "3:41 pm" });
l = addLesson(l, { id: "b", at: 2, said: "Set alarm 3:40", wrong: "3:40 pm", right: "3:41 pm" });
ok(l.length === 1 && l[0].n === 2 && lessonLines(l, "set alarm 3:40")[0].includes("later version") && parseLessons(JSON.stringify(l)).length === 1 && parseLessons("x").length === 0 && dropLesson(l, "a").length === 0, "lessons merge, print and parse");

// lessons are never dropped, and the right ones are picked
let many: ReturnType<typeof addLesson> = [];
for (let i = 0; i < 120; i++) many = addLesson(many, { id: "x" + i, at: i, said: `topic${i} thing`, wrong: "a", right: "b" });
ok(many.length === 120, "no lesson is dropped to make room");
many = addLesson(many, { id: "k", at: 500, said: "wake me for the flight", wrong: "6 am", right: "5 am" });
ok(lessonLines(many, "set an alarm to wake me before my flight tomorrow")[0].includes("flight"), "a matching old lesson is found among many");
ok(lessonLines(many, "what is the capital of France").length === 0, "an unrelated question gets no lessons");
ok(lessonLines(many, "remind me at 9").length === 2, "an alarm request with no close match gets the latest two");
many = addLesson(many, { id: "k2", at: 600, said: "Wake me for the flight", wrong: "6 am", right: "5 am" });
ok(lessonLines(many, "wake me for the flight")[0].includes("corrected 2 times"), "a repeated lesson is stronger");
ok(lessonLines(addLesson([], { id: "o", at: 1, said: "wake me", wrong: "6", right: "7" }), "wake me")[0].includes("weaker hint"), "a once-only lesson says it is weaker");
if (bad) process.exit(1);
