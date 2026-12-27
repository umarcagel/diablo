import { HARD_TASKS, STRATEGIES, bestStrategy, cleanHardHistory, extractAnswer, hardReply, isHardScoreCommand, isHardTestCommand, isRight, runHardBench, runUnreachable } from "../shared/hard-bench";
import { createAsker } from "../shared/ask";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) bad++; };

ok(HARD_TASKS.length >= 30, `at least 30 questions (${HARD_TASKS.length})`);
ok(new Set(HARD_TASKS.map((t) => t.id)).size === HARD_TASKS.length, "ids are unique");
ok(extractAnswer("so\nANSWER: 12") === "12", "extract marker");
ok(extractAnswer("**Answer:** 1,670\nthanks") === "1,670", "extract bold marker");
ok(extractAnswer("a\nb\n42") === "42", "extract last line");
ok(isRight({ expect: 1670 }, "1,670"), "thousands comma");
ok(isRight({ expect: 397.8 }, "397.80"), "decimal");
ok(!isRight({ expect: 5 }, "10 cents"), "wrong number");
ok(isRight({ expect: "bob" }, "Bob"), "word");
ok(!isRight({ expect: "bob" }, "Bobby"), "whole word");
ok(isRight({ expect: "8:10" }, "8:10 am"), "time");
ok(!isRight({ expect: 5 }, ""), "empty is wrong");
ok(isHardTestCommand("test your thinking") && isHardTestCommand("Run a hard test") && !isHardTestCommand("test"), "test command");
ok(isHardScoreCommand("hard score") && isHardScoreCommand("show my thinking score") && !isHardScoreCommand("my score"), "score command");

// a fake AI: the "plain" prompts get the right answer for maths only; "careful" prompts always right
const byQ = new Map(HARD_TASKS.map((t) => [t.q, t]));
const asker = createAsker({
  providers: async () => [{ id: "groq", name: "Groq", chatUrl: "x", apiKey: "k", model: "m" }],
  fetch: async (_u, init) => {
    const body = JSON.parse(init.body);
    const user: string = body.messages[body.messages.length - 1].content;
    const careful = body.messages.some((m: { role: string }) => m.role === "system");
    const t = [...byQ.values()].find((x) => user.startsWith(x.q));
    const right = !!t && (careful || t.group === "maths");
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: `thinking\nANSWER: ${right ? t!.expect : "nope"}` } }] }) };
  },
}).ask;

(async () => {
  let progress = 0;
  const run = await runHardBench(asker, { version: "1", onProgress: () => { progress++; }, now: () => new Date("2026-12-27T10:00:00Z") });
  ok(progress === HARD_TASKS.length * STRATEGIES.length, "progress reported for every call");
  const plain = run.results.find((r) => r.id === "plain")!, careful = run.results.find((r) => r.id === "careful")!;
  ok(plain.passed === HARD_TASKS.filter((t) => t.group === "maths").length, `plain only gets maths (${plain.passed})`);
  ok(careful.passed === HARD_TASKS.length && careful.misses.length === 0, "careful gets all");
  ok(bestStrategy([run]) === "careful", "best strategy found");
  ok(!runUnreachable(run), "reachable");
  ok(/step by step/.test(hardReply([run])) && /Best way/.test(hardReply([run])), "reply shows strategies");
  const down = await runHardBench(createAsker({ providers: async () => [], fetch: async () => { throw new Error("x"); } }).ask, { version: "1" });
  ok(runUnreachable(down), "no keys = unreachable, not kept");
  ok(cleanHardHistory("junk").length === 0 && cleanHardHistory([run]).length === 1, "history cleaning");
  ok(/not tested/.test(hardReply([])), "empty reply");
  // gemini native shape
  const g = createAsker({ providers: async () => [{ id: "gemini", name: "Gemini", chatUrl: "u", apiKey: "k", model: "m", native: "gemini" }], fetch: async (_u, init) => { ok(!!JSON.parse(init.body).contents && init.headers["x-goog-api-key"] === "k", "gemini request shape"); return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "hi" }] } }] }) }; } });
  ok((await g.ask("q")).text === "hi", "gemini reply parsed");
  process.exit(bad ? 1 : 0);
})();
