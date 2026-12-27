import { calc, forReader, isHardQuestion, runCalcs, thinkCommand, thinkHard } from "../shared/think";
import { createAsker } from "../shared/ask";
import { HARD_TASKS } from "../shared/hard-bench";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) bad++; };

ok(calc("0.17*2340") === 397.8, "calc percent as decimal");
ok(calc("23*47+19*31") === 1670, "calc sums");
ok(calc("2^10-3^5") === 781, "calc powers");
ok(calc("(120+90)/(2+2)") === 52.5, "calc brackets");
ok(calc("1,000*1.1^3") === 1331, "calc comma and power");
ok(calc("17%*2340") === 397.8, "calc percent sign");
ok(calc("process.exit()") === null && calc("2+") === null && calc("1/0") === null && calc("") === null, "calc refuses code and nonsense");
ok(runCalcs("1. plan\nCALC: 12*12\n2) CALC: 3+4 = 7\nCALC: banana").length === 2, "runCalcs takes valid lines only");

ok(thinkCommand("think hard about how many days are in 7 weeks plus 3 days")?.kind === "now", "command now");
ok(thinkCommand("turn off think hard")?.kind === "off" && thinkCommand("turn on think hard automatically")?.kind === "on", "on/off");
ok(thinkCommand("think hard") === null || thinkCommand("think hard")?.kind === "status", "bare phrase is not a question");
ok(thinkCommand("what is the weather") === null, "unrelated");

ok(isHardQuestion("A train goes 120 km at 60 km/h, then 90 km at 45 km/h. What is its average speed for the whole trip?"), "hard maths");
ok(isHardQuestion("If I invest 5000 at 7% compound interest for 12 years, how much will I have at the end?"), "hard compound");
ok(!isHardQuestion("what is the weather like in Lagos today please"), "weather not hard");
ok(!isHardQuestion("how many steps did I take"), "short not hard");
ok(!isHardQuestion("tell me a joke about programmers and cats please"), "joke not hard");
ok(!isHardQuestion("call mum and tell her I will be late tonight by about 30 minutes?"), "command not hard");
ok(HARD_TASKS.filter((t) => t.group !== "find").filter((t) => isHardQuestion(t.q)).length >= 12, "most test questions count as hard");

ok(forReader("x\nANSWER: 4") === "x\nAnswer: 4", "reader marker");

// fake AI: plan lists a CALC, solver sees the exact value, examiner flags once
let prompts: string[] = [];
const mk = (examiner: string) => createAsker({
  providers: async () => [{ id: "groq", name: "Groq", chatUrl: "x", apiKey: "k", model: "m" }],
  fetch: async (_u, init) => {
    const body = JSON.parse(init.body); const u: string = body.messages[body.messages.length - 1].content; prompts.push(u);
    const c = u.startsWith("Question:") && u.includes("Do NOT solve") ? "1. add\nCALC: 23*47" : u.includes("strict examiner") ? examiner : u.includes("examiner found") ? "fixed\nANSWER: 1081" : "so\nANSWER: 1081";
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: c } }] }) };
  },
}).ask;
(async () => {
  const a = await thinkHard(mk("OK"), "What is 23 x 47?");
  ok(a.calls === 3 && !a.corrected && a.calcs === 1, "three calls when the check says OK");
  ok(prompts.some((p) => p.includes("23*47 = 1081")), "the solver is given the exact calculation");
  prompts = [];
  const b = await thinkHard(mk("PROBLEM: misread"), "What is 23 x 47?");
  ok(b.calls === 4 && b.corrected && /1081/.test(b.text), "four calls and a correction when the check finds a problem");
  let failing = 0;
  const c = await thinkHard(createAsker({ providers: async () => [{ id: "g", name: "G", chatUrl: "x", apiKey: "k", model: "m" }], fetch: async (_u, init) => { const u = JSON.parse(init.body).messages.pop().content; if (u.includes("strict examiner")) { failing++; throw new Error("down"); } return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "ANSWER: 7" } }] }) }; } }).ask, "q");
  ok(failing === 1 && /7/.test(c.text) && !c.corrected, "a failing check keeps the solved answer");
  let threw = false; try { await thinkHard(createAsker({ providers: async () => [], fetch: async () => { throw new Error("x"); } }).ask, "q"); } catch { threw = true; }
  ok(threw, "no AI at all throws");
  process.exit(bad ? 1 : 0);
})();
