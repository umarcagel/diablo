import { APP_CHECK_YML, changeAppPrompt, changePrompt, fixAppPrompt, newAppPrompt, stateLine } from "../shared/builder";
import { DIABLO_RULES, UNIVERSAL_RULES, addLesson, cleanPlan, layer2FromAbout, lessonFromFailure, planPrompt, rulesBlock } from "../shared/builder-rules";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

ok(UNIVERSAL_RULES.length >= 8 && UNIVERSAL_RULES.every((r) => r.length < 200), "the universal rules are short and few");
ok(UNIVERSAL_RULES.some((r) => /Never delete/.test(r)) && UNIVERSAL_RULES.some((r) => /arbitrary limit/.test(r)) && UNIVERSAL_RULES.some((r) => /one item at a time/.test(r)), "they cover deleting, limits and storage");
ok(!UNIVERSAL_RULES.join(" ").match(/Diablo/), "layer 1 holds nothing about Diablo itself");
ok(DIABLO_RULES.some((r) => /features\.json/.test(r)), "layer 2 for Diablo holds its own rules");

const block = rulesBlock(layer2FromAbout("Tip app", "for waiters; never lose a tip"), ["A check failed with: x. Do not repeat this."]);
ok(/1\. Do exactly/.test(block) && /never lose a tip/.test(block) && /Mistakes made here before/.test(block), "the block has both layers and the lessons");
ok(rulesBlock(undefined, []).indexOf("Rules for this project") === -1, "no layer 2 means no empty heading");
ok(rulesBlock("", Array.from({ length: 40 }, (_, i) => `l${i}`)).split("- l").length - 1 === 15, "only the newest 15 lessons go in a prompt");

ok(addLesson(["a"], "b").join() === "b,a" && addLesson(["a"], "a").join() === "a" && addLesson(undefined, "  ").length === 0, "lessons are newest first, never doubled, never empty");
ok(addLesson([], "x".repeat(900))[0].length === 300, "one lesson is one short line");
ok(/index.html is missing/.test(lessonFromFailure("CHECK FAILED\nindex.html is missing") ?? ""), "a lesson comes from the first real line of a failure");
ok(lessonFromFailure("CHECK FAILED\n") === null && lessonFromFailure("") === null, "an empty failure gives no lesson");

const plan = cleanPlan("Sure!\n- First thing\n* Second thing\n```js\ncode()\n```\n3) Third\n4. Fourth\n5. Fifth\n6. Sixth\n7. Seventh");
ok(plan.split("\n").length === 6 && plan.startsWith("1. Sure!") && !/code\(\)/.test(plan), "a plan is at most 6 plain numbered lines with no code");
ok(cleanPlan("") === "" && cleanPlan("x") === "", "an empty plan stays empty");
ok(/Do not write any code/.test(planPrompt("make a tip app", block, "app")) && /make a tip app/.test(planPrompt("make a tip app", block, "app")), "the plan prompt forbids code and holds the request");

const R = "RULES-MARKER";
ok(newAppPrompt("x", R).includes(R) && changeAppPrompt("x", [], R).includes(R) && fixAppPrompt("x", [], "f", R).includes(R) && changePrompt("x", [], "f", R).includes(R), "every prompt carries the rules");
ok(!newAppPrompt("x").includes("Rules you must follow"), "prompts still work without rules");

ok(/maxlength/.test(APP_CHECK_YML) && /confirm\(/.test(APP_CHECK_YML), "the app check refuses text limits and deleting without asking");
ok(/not tried on a phone/.test(stateLine({ state: "passed" } as never)), "a passed check says it is not tried on a phone");
if (bad) process.exit(1);
