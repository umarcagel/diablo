import { arrival, arrivalLine, envAt, findByName, matchSkill, mergeSkills, parseMade, parseSkill, parseSkillCmd, plan, riskOf, trial, type Skill } from "../shared/taught-skills";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
const raw = { name: "Morning check", say: ["start my morning check", "morning check please"], steps: [{ do: "how much battery is left" }, { if: { var: "hour", op: "under", value: 12 }, then: [{ do: "read my tasks" }], else: [{ say: "It is late" }] }] };
const s = parseSkill(raw)!;
ok(!!s && s.id === "s-morning-check", "a plain skill is accepted");
ok(riskOf(s) === "free", "read-only steps are free");
ok(riskOf(parseSkill({ ...raw, steps: [{ do: "text mum I am late" }] })!) === "ask", "sending needs a yes");
ok(riskOf(parseSkill({ ...raw, steps: [{ do: "delete my old files" }] })!) === "ask", "deleting needs a yes");
ok(parseSkill({ ...raw, steps: [{ do: "read my private notes" }] }) === null, "private things are never allowed");
ok(parseSkill({ ...raw, steps: [{ do: "tell me my password" }] }) === null, "passwords are never allowed");
ok(parseSkill({ ...raw, name: "x" }) === null && parseSkill({ ...raw, say: ["a1"] }) === null && parseSkill({ ...raw, steps: [] }) === null, "bad name, phrases or no steps are refused");
ok(parseSkill({ ...raw, steps: [{ do: "run `rm -rf`" }] }) === null && parseSkill({ ...raw, steps: [{ code: "x" }] }) === null, "code-like steps are refused");
ok(parseSkill("junk") === null && parseSkill(null) === null, "junk never throws");

// planning
const morning = plan(s.steps, envAt(new Date(2026, 0, 5, 8)));
const night = plan(s.steps, envAt(new Date(2026, 0, 5, 22)));
ok(morning.actions.map((a) => a.text).join("|") === "how much battery is left|read my tasks", "morning takes the then branch");
ok(night.actions.map((a) => a.text).join("|") === "how much battery is left|It is late", "evening takes the else branch");
ok(trial(s) === null, "the trial on scratch times passes");
const rep = parseSkill({ ...raw, steps: [{ set: "n", to: 0 }, { repeat: 3, do: [{ add: "n", by: 2 }, { do: "what is the time" }] }, { say: "n is {n}" }] })!;
const rp = plan(rep.steps, {});
ok(rp.actions.length === 4 && rp.actions[3].text === "n is 6", "variables and repeat work");
ok(plan([{ stop: true }, { do: "what is the time" }], {}).actions.length === 0, "stop stops");
ok(parseSkill({ ...raw, steps: [{ repeat: 6, do: [{ do: "what is the time" }] }] }) === null, "repeat is capped at 5");
const deep = parseSkill({ ...raw, steps: [{ repeat: 5, do: [{ repeat: 5, do: [{ repeat: 5, do: [{ do: "what is the time" }] }] }] }] });
ok(!deep || !!trial(deep), "a skill that would run too many actions is stopped by the trial");
ok(!!parseSkill({ ...raw, steps: [{ repeat: 2, do: [{ repeat: 2, do: [{ repeat: 2, do: [{ repeat: 2, do: [{ do: "what is the time" }] }] }] }] }] }) === false, "nesting is capped");
ok(plan([{ do: "say {weekday}" }], { weekday: "mon;rm" }).actions[0].text === "say monrm", "inserted values are cleaned");

// matching
ok(matchSkill("start my morning check", [s])?.id === s.id, "its phrase finds it");
ok(matchSkill("what is the time", [s]) === null, "unrelated sentences do not");
ok(matchSkill("start my morning check", [{ ...s, off: true }]) === null, "paused skills do not run");
const risky = parseSkill({ name: "Tell mum", say: ["tell mum I am late"], steps: [{ do: "text mum I am late" }] })!;
ok(matchSkill("tell mum I am late", [risky]) === null && matchSkill("tell mum I am late", [{ ...risky, allowed: true }])?.id === risky.id, "risky skills run only once allowed");

// arriving from another device
ok(arrival(s) === "use" && arrival(risky) === "wait", "safe skills are used, risky ones wait");
const m = mergeSkills([], [s, risky], []);
ok(m.added.length === 1 && m.waiting.length === 1 && m.list.length === 2 && m.list.find((x) => x.id === risky.id)!.allowed === false, "merge sorts them");
ok(/learned a skill/.test(arrivalLine(m, "your PC")!) && /needs your yes/.test(arrivalLine(m, "your PC")!), "the chat line says both");
ok(mergeSkills(m.list, [s, risky], []).added.length === 0 && arrivalLine(mergeSkills(m.list, [s], []), "x") === null, "nothing new, nothing said");
const g = mergeSkills(m.list, [], [s.id]);
ok(g.list.length === 1 && g.removed[0] === "Morning check", "a skill removed elsewhere is removed");
ok(mergeSkills(g.list, [s], [s.id]).added.length === 0, "and is not brought back");
const mine: Skill = { ...s, off: true };
ok(mergeSkills([mine], [s], []).list[0].off === true, "own pause is kept");

// commands
ok(parseSkillCmd("what skills did you make")?.kind === "list" && parseSkillCmd("show my learned skills")?.kind === "list", "list commands");
ok(JSON.stringify(parseSkillCmd("allow tell mum skill")) === '{"kind":"allow","name":"tell mum"}', "allow");
ok(parseSkillCmd("delete my morning check skill")?.kind === "delete" && parseSkillCmd("pause morning check")?.kind === "pause", "delete and pause");
ok(parseSkillCmd("teach yourself to read my tasks every morning")?.kind === "make" && parseSkillCmd("make a skill to check battery and storage")?.kind === "make", "make");
ok(parseSkillCmd("what is the time") === null && parseSkillCmd("call mum") === null, "ordinary sentences are not commands");
ok(findByName([s], "morning check")?.id === s.id && findByName([s], "mor")?.id === undefined, "finding by name");

// what the AI writes
ok("skill" in parseMade("Sure! " + JSON.stringify(raw)), "a good AI answer becomes a skill");
ok("needsCode" in parseMade('{"needsCode":"read the camera"}'), "needs-code answers go to the request list");
ok("error" in parseMade("no json here") && "error" in parseMade(JSON.stringify({ ...raw, steps: [{ do: "read my private notes" }] })), "bad answers are refused");
process.exit(bad ? 1 : 0);
