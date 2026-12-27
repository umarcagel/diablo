/** The hard-problem test on the phone: runs in the background, keeps every result for good, logs it, repeats weekly. */
import Constants from "expo-constants";

import { cleanHardHistory, hardReply, runHardBench, runUnreachable, type HardRun } from "../shared/hard-bench";
import { logActivity } from "./activity";
import { ask, askProviders } from "./asker";
import { kv } from "./storage";

const KEY = "diablo.hard.v1";
const WEEK = 7 * 24 * 3600 * 1000;
let running = false;
let progress = "";

export async function loadHard(): Promise<HardRun[]> {
  try { const raw = await kv.getItem(KEY); return cleanHardHistory(raw ? JSON.parse(raw) : []); } catch { return []; }
}

export const hardRunning = (): boolean => running;

/** Starts the test in the background. Returns a plain sentence at once. */
export async function startHardTest(): Promise<string> {
  if (running) return `I am already testing my thinking${progress ? ` (${progress})` : ""}. Ask 'hard score' in a few minutes.`;
  const providers = await askProviders();
  if (!providers.length) return "I need an AI key first to test my thinking (Menu > AI providers).";
  running = true; progress = "starting";
  void (async () => {
    try {
      const run = await runHardBench(ask, { version: Constants.expoConfig?.version ?? "0", provider: providers[0].id, onProgress: (d, t) => { progress = `${d} of ${t} answers`; } });
      if (runUnreachable(run)) { void logActivity({ tool: "selftest", cat: "other", ok: false, summary: "Thinking test could not reach the AI" }); return; }
      const history = await loadHard();
      await kv.setItem(KEY, JSON.stringify([...history, run]));
      void logActivity({ tool: "selftest", cat: "other", ok: true, summary: `Thinking test: ${run.results.map((r) => `${r.id} ${r.passed}/${r.total}`).join(", ")} (${providers[0].name})` });
    } catch { /* a failed test never breaks the app */ } finally { running = false; progress = ""; }
  })();
  return `Testing my thinking now with ${PROVIDERS_NAME(providers[0].name)}. It takes a few minutes in the background and uses a few cents of AI. Ask 'hard score' later for the result.`;
}
const PROVIDERS_NAME = (n: string) => n;

export async function hardAnswer(): Promise<string> {
  const h = await hardReply(await loadHard());
  return running ? `${h}\n(A new test is running now: ${progress}.)` : h;
}

/** Quietly repeats the test once a week when AI keys exist. Never asks, costs a few cents. */
export async function maybeWeeklyHard(): Promise<void> {
  if (running) return;
  const h = await loadHard();
  const last = h[h.length - 1];
  if (last && Date.now() - Date.parse(last.at) < WEEK) return;
  if (!last) return; // the first test is only run when asked
  await startHardTest();
}
