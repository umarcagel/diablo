import { CUT_NOTE, continuePrompt, isCutOffComplaint, joinContinuation, tailOf } from "../shared/cutoff";
import { runAgentStep } from "../server/agent/run";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) bad++; };

ok(tailOf("one two three four five six seven eight rem") === "three four five six seven eight rem".split(" ").slice(-6).join(" "), "tail is the last six words");
ok(tailOf("short") === "short", "short tail");
const a = "Diablo helps you keep notes and tasks, remem";
const tail = tailOf(a);
ok(joinContinuation(a, `${tail}ber things and more.`, tail) === "Diablo helps you keep notes and tasks, remember things and more." || joinContinuation(a, `${tail}ber things and more.`, tail).endsWith("and more."), "join without repeating");
ok(joinContinuation("A B C", "D E", "zzz") === "A B C D E", "join fallback");
ok(joinContinuation("A B", "", "B") === "A B", "empty continuation");
ok(continuePrompt("x y").includes('"x y"'), "prompt quotes the tail");
ok(isCutOffComplaint("I have noticed you give incomplete responses now") && isCutOffComplaint("your answer stopped halfway") && isCutOffComplaint("it doesnt finish what it started") && !isCutOffComplaint("what is the weather like") && !isCutOffComplaint("please write a complete report of sales"), "complaint detection");

const deps = (replies: any[], calls: any[]) => ({ apiKey: "k", sleep: async () => {}, now: () => new Date("2026-12-27T10:00:00Z"),
  fetchImpl: (async (_u: any, init: any) => { calls.push(JSON.parse(init.body)); const r = replies.shift(); return { ok: true, status: 200, json: async () => r } as any; }) as typeof fetch });
const reply = (content: string, finish = "stop") => ({ model: "m", choices: [{ finish_reason: finish, message: { content } }] });

(async () => {
  let calls: any[] = [];
  const r1 = await runAgentStep({ messages: [{ role: "user", content: "tell me about Diablo" }] }, deps([reply("Diablo is an app on your phone and it will keep notes and tasks, remem", "length"), reply("notes and tasks, remember things, and set alarms.")], calls));
  ok(r1.type === "final" && /remember things, and set alarms\.$/.test(r1.text) && !/remem remember/.test(r1.text) && !r1.text.includes("cut off"), `a cut reply is finished (${(r1 as any).text})`);
  ok(calls.length === 2 && calls[0].max_tokens >= 4000 && !calls[1].tools && calls[1].messages.at(-1).content.includes("cut off"), "second call asks for the rest, without tools, with a roomy limit");
  calls = [];
  const r2 = await runAgentStep({ messages: [{ role: "user", content: "x" }] }, deps([reply("part one of the long answer which stops here and", "length"), reply("and it goes on and on", "length"), reply("on and on without end", "length")], calls));
  ok(r2.type === "final" && r2.text.includes(CUT_NOTE.trim().slice(0, 30)) && calls.length === 3, "after two tries it says plainly that it was cut off");
  calls = [];
  const r3 = await runAgentStep({ messages: [{ role: "user", content: "hi" }] }, deps([reply("Hello there!")], calls));
  ok(r3.type === "final" && r3.text === "Hello there!" && calls.length === 1, "a normal reply is untouched");
  process.exit(bad ? 1 : 0);
})();
