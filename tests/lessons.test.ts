import { addLesson, dropLesson, lessonLines, parseLessons } from "../shared/lessons";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
let l = addLesson([], { id: "a", at: 1, said: "set alarm 3:40", wrong: "3:40 pm", right: "3:41 pm" });
l = addLesson(l, { id: "b", at: 2, said: "Set alarm 3:40", wrong: "3:40 pm", right: "3:41 pm" });
ok(l.length === 1 && l[0].n === 2 && lessonLines(l)[0].includes("later version") && parseLessons(JSON.stringify(l)).length === 1 && parseLessons("x").length === 0 && dropLesson(l, "a").length === 0, "lessons merge, print and parse");
if (bad) process.exit(1);
