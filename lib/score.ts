/** Diablo's score on the phone: takes the fixed test, keeps every result for good, and tells the self-test when it slipped. */
import Constants from "expo-constants";

import { addRun, change, cleanHistory, runBench, scoreReply, slipped, type Run } from "../shared/score";
import { weakLine } from "../shared/outcomes";
import { logActivity } from "./activity";
import { loadLedger } from "./outcomes";
import { kv } from "./storage";
import { reportError } from "./report-error";

const KEY = "diablo.score.v1";

export async function loadScores(): Promise<Run[]> {
  try { const raw = await kv.getItem(KEY); return cleanHistory(raw ? JSON.parse(raw) : []); } catch { return []; }
}

/** Takes the test now, keeps it (never pruned), writes it to the activity log. Returns the run and the one before it. */
export async function takeScore(): Promise<{ run: Run; prev: Run | undefined }> {
  const history = await loadScores();
  const version = Constants.expoConfig?.version ?? "0";
  const run = runBench(version);
  const prev = history[history.length - 1];
  try { await kv.setItem(KEY, JSON.stringify(addRun(history, run))); } catch (e) { reportError("score", e); /* the score is a bonus, never breaks the self-test */ }
  const c = change(prev, run);
  void logActivity({ tool: "selftest", cat: "other", ok: !slipped(prev, run), summary: `Score ${run.score} out of 100 (${run.passed} of ${run.total} tasks)${c.dir === "up" ? `, up ${c.by}` : c.dir === "down" ? `, down ${c.by}` : ""}` });
  return { run, prev };
}

/** "my score": takes a fresh score and shows it with the trend. */
export async function scoreAnswer(): Promise<string> {
  await takeScore();
  const weak = weakLine(await loadLedger());
  return scoreReply(await loadScores()) + (weak ? `\n${weak}` : "");
}
