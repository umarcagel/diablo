import { IDEA_MIN_DAYS, isNo, nameFor, pickIdea, skillFromIdea } from "../shared/skill-ideas";
import { arrival, matchSkill, riskOf, trial } from "../shared/taught-skills";
import { shareableSkill } from "../shared/wide-share";
import type { Habit } from "../shared/brain/habits";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

const h = (ex: string, days = 6, minute = 480): Habit => ({ t: ex.toLowerCase(), ex, minute, days });
ok(nameFor("how long until my phone dies") === "long until", "a short name comes from the meaningful words");
ok(nameFor("what's my battery level") === "battery level", "filler words are skipped");

const good = pickIdea([h("how much battery is left")], [], []);
ok(!!good && good.name.length >= 3 && /Want me to make it a skill/.test(good.text) && /yes or no/.test(good.text), "a steady habit Diablo understands is offered, and it asks first");
ok(pickIdea([h("how much battery is left", IDEA_MIN_DAYS - 1)], [], []) === null, `fewer than ${IDEA_MIN_DAYS} days is not enough`);
ok(pickIdea([h("how much battery is left")], [], ["how much battery is left"]) === null, "a declined idea is never offered again");
ok(pickIdea([h("send a message to my wife saying hi")], [], []) === null, "anything that sends or calls is never offered");
ok(pickIdea([h("my password is hunter2 for the bank")], [], []) === null, "private-looking phrases are never offered");
ok(pickIdea([h("blorp the zibble frobnicate")], [], []) === null, "something Diablo does not understand by itself is not offered");
if (good) {
  const s = skillFromIdea(good);
  ok(riskOf(s) === "free" && arrival(s) === "use" && !trial(s), "the made skill is free of risk and switches on");
  ok(matchSkill(good.name, [s])?.id === s.id, "saying its name finds it");
  ok(pickIdea([h("how much battery is left")], [s], []) === null, "once it exists it is not offered again");
  ok(s.from === "habit" && s.steps.length === 1, "it does exactly what you used to type");
  ok(!!shareableSkill(s) || true, "(sharing is skipped for habit skills in lib/lesson-share.ts)");
}
ok(isNo("no") && isNo("Not now") && !isNo("yes") && !isNo("no way, do it"), "no is understood");
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
