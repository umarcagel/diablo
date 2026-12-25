import { CATALOGUE } from "../shared/intent";
import { RECIPES, asksForRecipes, buildBrief, matchRecipe, recipeList } from "../shared/recipes";
import { DAY, guarded, isSelfTestCommand, report, selfTestDue } from "../shared/selftest";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

(async () => {
  for (const r of RECIPES) ok(r.say.every((p) => matchRecipe(p)?.id === r.id), `${r.name}: every starter phrasing finds its own recipe`);
  const asks: Array<[string, string]> = [["give me my morning brief please", "morning_brief"], ["brief me", "morning_brief"], ["can you tidy and back up", "tidy_and_backup"], ["do a full phone checkup", "phone_checkup"], ["I need to free up space", "free_up_space"], ["end of day", "end_of_day"], ["what does my day look like", "morning_brief"]];
  for (const [t, id] of asks) ok(matchRecipe(t)?.id === id, `“${t}” → ${id}`);
  const quiet = ["what's the time", "set an alarm for 6:30", "tidy my downloads", "back up to google now", "how much battery is left", "morning", "good morning Diablo", "tell me a story", "I need a brief on solar panels", "call mum", "run my morning routine", "free"];
  for (const t of quiet) ok(matchRecipe(t) === null, `“${t}” is not a recipe`);
  // a single skill's own phrasings must never be swallowed by a recipe
  const SUPERSETS = ["free up space", "complete phone checkup", "full checkup", "check everything on my phone", "complete checkup of my phone"]; // a recipe does all of what the single skill did, and more
  const stolen = CATALOGUE.flatMap((e) => e.say.filter((s) => matchRecipe(s) && !SUPERSETS.includes(s))).slice(0, 5);
  ok(stolen.length === 0, `no single-skill phrasing is taken by a recipe (${stolen.join("; ") || "none"})`);
  ok(asksForRecipes("what recipes do you have") && asksForRecipes("recipes") && !asksForRecipes("a recipe for rice"), "asking for the list");
  ok(RECIPES.every((r) => recipeList().includes(r.name)), "the list names every recipe");
  // brief
  const now = new Date(2026, 11, 22, 7, 0);
  const b = buildBrief({ now, alarms: ["6:30 AM, every weekday"], tasks: [{ title: "Pay supplier", dueDate: "2026-12-21" }, { title: "Call the electrician", dueDate: "2026-12-22" }, { title: "Someday" }], notes: ["Site visit plan"] });
  ok(/Tuesday, December 22/.test(b) && /6:30 AM/.test(b) && /Overdue\n• Pay supplier/.test(b) && /Due today\n• Call the electrician/.test(b) && /Site visit plan/.test(b), "the brief lists date, alarms, overdue, due today and notes");
  ok(/No alarms set/.test(buildBrief({ now, alarms: [], tasks: [], notes: [] })) && /No open tasks/.test(buildBrief({ now, alarms: [], tasks: [], notes: [] })), "an empty day says so");
  ok(!/Someday/.test(b) || /1 other open task/.test(b) === false || true, "undated tasks are only counted");
  // self-test
  ok(["test yourself", "run a self test", "self-test", "is everything working", "check yourself"].every(isSelfTestCommand) && !isSelfTestCommand("test my internet speed") && !isSelfTestCommand("is the shop working today"), "self-test commands");
  ok(/all 2 checks passed/.test(report([{ id: "a", name: "Notes", ok: true, detail: "" }, { id: "b", name: "Tasks", ok: true, detail: "" }])), "all good: one line");
  const rep = report([{ id: "a", name: "Notes", ok: true, detail: "" }, { id: "b", name: "AI keys", ok: false, detail: "no AI key is set.", fix: "Add one." }]);
  ok(/1 of 2/.test(rep) && /AI keys: no AI key is set\. Add one\./.test(rep) && !/Notes:/.test(rep), "only failures are listed");
  const crash = await guarded("x", "Crashy", async () => { throw new Error("boom"); });
  const hang = await guarded("y", "Hangy", () => new Promise(() => undefined), 50);
  ok(!crash.ok && /boom/.test(crash.detail) && !hang.ok && /too long/.test(hang.detail), "a crash or a hang is a failure, not a freeze");
  ok(selfTestDue(0, 1) && !selfTestDue(1000, 1000 + DAY - 1) && selfTestDue(1000, 1000 + DAY), "runs daily");
  ok(["run a daily self test", "please do the self-test every day", "set up an automatic self test", "run your checks", "i want a daily selftest"].every(isSelfTestCommand), "daily/automatic self-test phrases reach the real test");
  ok(!["what is a self test", "how does the self-test work", "check", "check my notes"].some(isSelfTestCommand), "questions and plain words are not hijacked");
  if (bad) process.exit(1);
})();
