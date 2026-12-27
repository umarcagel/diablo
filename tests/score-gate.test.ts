/** The gate for Diablo's own changes: the score must never fall below the baseline, and tasks may never be removed. Claude raises the baseline by hand after a real improvement. */
import { readFileSync } from "node:fs";
import { runBench } from "../shared/score";
const base = JSON.parse(readFileSync("shared/score-baseline.json", "utf8")) as { score: number; total: number };
const r = runBench("gate");
console.log(`SCORE ${r.score} out of 100 (${r.passed} of ${r.total}); baseline ${base.score} (${base.total} tasks)`);
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
ok(r.score >= base.score - 0.05, `the score has not fallen below the baseline (${r.score} vs ${base.score}). Still getting wrong: ${r.misses.slice(0, 5).join("; ")}`);
ok(r.total >= base.total, "no test task has been removed");
process.exit(bad ? 1 : 0);
