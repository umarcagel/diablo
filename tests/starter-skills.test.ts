import { addStarter, cookbook, isStarterCmd, KNOWN_STEPS, makePromptWithCookbook, STARTER, starterReply, starterSkills } from "../shared/starter-skills";
import { arrival, doTexts, matchSkill, plan, envAt, riskOf, trial, parseMade } from "../shared/taught-skills";
import { doKnown, shareableSkill } from "../shared/wide-share";
import { routeOf } from "../shared/routes";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

const pack = starterSkills();
ok(pack.length === STARTER.length, `every one of the ${STARTER.length} starter skills passes the safety rules`);
ok(pack.length >= 30, "the pack has at least 30 skills");
ok(new Set(pack.map((k) => k.id)).size === pack.length, "skill names are all different");
ok(pack.every((k) => riskOf(k) === "free" && arrival(k) === "use"), "none needs your yes: nothing sends, deletes or calls");
ok(pack.every((k) => !trial(k)), "each one does something on weekdays, weekends, mornings and evenings");
ok(pack.every((k) => doTexts(k.steps).every(doKnown)), "every step is a sentence Diablo understands by itself");
ok(pack.every((k) => doTexts(k.steps).every((t) => (KNOWN_STEPS as readonly string[]).includes(t) || t === "daily summary" || t === "test yourself")), "steps only use the listed abilities");
ok(pack.every((k) => shareableSkill(k)), "they also pass the sharing rules (so the AI's example skills are always valid)");
const clashes = pack.filter((k) => k.say.some((p) => matchSkill(p, pack)?.id !== k.id));
ok(clashes.length === 0, `each skill is found by its own phrases${clashes.length ? ": " + clashes.map((k) => k.name).join(", ") : ""}`);
const said = pack.flatMap((k) => k.say.map((p) => p.toLowerCase()));
ok(new Set(said).size === said.length, "no two skills share a phrase");
ok(pack.every((k) => plan(k.steps, envAt(new Date(2026, 0, 5, 7))).actions.length > 0 && plan(k.steps, envAt(new Date(2026, 0, 10, 22))).actions.length > 0), "each plans real actions at 7 am Monday and 10 pm Saturday");

const added = addStarter([], []);
ok(added.added.length === pack.length && added.list.length === pack.length, "adding puts them all in");
ok(pack.every((k) => k.from === "starter pack") && added.added.every((k) => k.allowed === true && !k.off), "they are marked as the starter pack and switched on");
const again = addStarter(added.list, []);
ok(again.added.length === 0, "adding twice adds nothing twice");
const gone = addStarter([], [pack[0].id, pack[1].id]);
ok(gone.added.length === pack.length - 2, "a skill you deleted is never added back");
const paused = addStarter(added.list.map((k, i) => (i === 0 ? { ...k, off: true } : k)), []);
ok(paused.added.length === 0 && paused.list[0].off === true, "a paused one stays paused");
const mine = [{ ...pack[2], say: ["my own words here"] }];
ok(addStarter(mine, []).list.find((k) => k.id === pack[2].id)?.say[0] === "my own words here", "your own version of a skill is never overwritten");
ok(/added \d+ starter skills/.test(starterReply(added)) && /already have every/.test(starterReply(again)), "the reply says what happened");

for (const t of ["add the starter skills", "install the starter pack", "activate the starter skills please", "give me the starter skills"]) ok(isStarterCmd(t) && routeOf(t) === "starter-skills", `understood: ${t}`);
ok(!isStarterCmd("what skills do you have") && !isStarterCmd("add a skill that tidies my downloads") && !isStarterCmd("starter") && !isStarterCmd("how do starter skills work today in detail please explain"), "other sentences are left alone");

// The cookbook
const book = cookbook(["Morning check", "My own"]);
ok(KNOWN_STEPS.every((s) => book.includes(`"${s}"`)), "the cookbook lists every real ability");
ok(/Morning check/.test(book) && /Do not repeat skills that already exist/.test(book), "it names skills that already exist so the AI does not repeat them");
const prompt = makePromptWithCookbook("check my phone each night", ["Quick glance"]);
ok(prompt.endsWith("Answer with the JSON only.") && prompt.includes("check my phone each night") && prompt.includes("Two examples") && (prompt.match(/Answer with the JSON only\./g) ?? []).length === 1, "the AI prompt keeps the old rules and adds the cookbook once");
ok(prompt.length < 4500, `the prompt stays small (${prompt.length} characters)`);
// The AI's best case: it copies an example style answer and it passes
const good = parseMade(JSON.stringify({ name: "Night check", say: ["night check", "check my phone tonight"], steps: [{ do: "how much battery is left" }, { do: "list my alarms" }] }));
ok("skill" in good, "a skill written the cookbook way passes");
ok(!doKnown("read my tasks") && routeOf("read my tasks") === null, "(note) task reading is not an offline ability, so the pack does not use it");
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
