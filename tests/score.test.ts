import { TASKS, addRun, change, cleanHistory, isScoreCommand, runBench, scoreReply, slipped } from "../shared/score";
import { routeOf } from "../shared/routes";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

const r = runBench("1.0", Date.parse("2026-12-26T10:00:00Z"));
ok(r.total >= 140 && r.total === r.passed + r.misses.length + (r.total - r.passed - r.misses.length), `the fixed test has ${r.total} tasks`);
ok(r.score > 60 && r.score < 100, `today's score (${r.score}) is real: neither zero nor already perfect, so it can still climb`);
ok(Object.keys(r.cats).length === 5, "all five groups are marked");
ok(new Set(TASKS.map((t) => t.cat + "|" + t.say)).size === TASKS.length, "no task is listed twice");
ok(runBench("1.0", r.at).score === r.score, "the same app always gets the same score (nothing random, no AI)");

// Slips and gains
const better = { ...r, at: r.at + 86_400_000, score: r.score + 1.5 };
const worse = { ...r, at: r.at + 2 * 86_400_000, score: r.score - 2 };
ok(change(undefined, r).dir === "first" && change(r, better).dir === "up" && change(better, worse).dir === "down" && change(r, { ...r }).dir === "same", "up, down, same and first are told apart");
ok(slipped(better, worse) && !slipped(r, better) && !slipped(undefined, r), "only a real drop is flagged");

// History is kept for good; a second run the same day replaces the first
let h = addRun([], r);
h = addRun(h, better); h = addRun(h, worse);
ok(h.length === 3, "each day is kept");
ok(addRun(h, { ...worse, score: 50 }).length === 4, "a different result the same day is kept as well (nothing is ever replaced)");
ok(addRun(h, { ...worse }).length === 3, "an exact repeat adds nothing new");
ok(cleanHistory([null, 5, { score: 1 }, r]).length === 1, "a damaged history is repaired, good runs kept");

// What he sees
const text = scoreReply(h);
ok(/My score is .* out of 100/.test(text) && /down/.test(text) && /Trend:/.test(text), "the reply gives the score, the change and the trend");
ok(/first score/.test(scoreReply([r])), "the first score says so");
ok(/no score yet/.test(scoreReply([])), "no score yet is said plainly");
ok(isScoreCommand("my score") && isScoreCommand("how smart are you") && isScoreCommand("show my score") && !isScoreCommand("what is the score of the match") && !isScoreCommand("how do you compare with Claude"), "the question is recognised and nothing else is taken");
ok(routeOf("show my score") === "score" && routeOf("how do you compare with Claude") === "scorecard", "it reaches its own handler");
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
