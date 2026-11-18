import { describe, expect, it } from "vitest";
import { GAP_AFTER_STOP_MS, MAX_ATTEMPTS, pieceBudgetMs, SpeechQueue, START_WAIT_MS, type PieceHandlers, type SpeechEngine } from "../shared/speech-queue";

/** A fake clock and a fake engine with scripted behaviour. */
function rig(script: (call: number, text: string, h: PieceHandlers) => void) {
  let now = 0;
  const timers: { id: number; at: number; fn: () => void }[] = [];
  let nextId = 1;
  const log: string[] = [];
  const finished: boolean[] = [];
  let calls = 0;
  const engine: SpeechEngine = {
    speak: (text, plain, h) => {
      log.push(`speak:${text}${plain ? ":plain" : ""}`);
      script(++calls, text, h);
    },
    stop: () => log.push("stop"),
    wake: () => log.push("wake"),
  };
  const q = new SpeechQueue(
    engine,
    {
      set: (fn, ms) => {
        const id = nextId++;
        timers.push({ id, at: now + ms, fn });
        return id;
      },
      clear: (id) => {
        const i = timers.findIndex((t) => t.id === id);
        if (i >= 0) timers.splice(i, 1);
      },
    },
    () => now,
    { onSpeaking: () => log.push("speaking"), onFinished: (f) => finished.push(f), log: (e) => log.push(`log:${e.ok}:${e.reason}`) },
  );
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > end) break;
      timers.shift();
      now = Math.max(now, t.at);
      t.fn();
    }
    now = end;
  };
  return { q, advance, log, finished };
}

describe("speaking one piece at a time", () => {
  it("speaks pieces in order and finishes once", () => {
    const r = rig((_c, _t, h) => { h.onStart(); h.onDone(); });
    r.q.play(["one.", "two.", "three."]);
    r.advance(1000);
    expect(r.log.filter((l) => l.startsWith("speak:"))).toEqual(["speak:one.", "speak:two.", "speak:three."]);
    expect(r.finished).toEqual([false]);
    expect(r.q.speaking).toBe(false);
  });

  it("waits a moment after a stop before speaking again", () => {
    const r = rig((_c, _t, h) => { h.onStart(); h.onDone(); });
    r.q.play(["a"]);
    r.advance(10);
    r.q.play(["b"]);
    expect(r.log.includes("speak:b")).toBe(false);
    r.advance(GAP_AFTER_STOP_MS + 5);
    expect(r.log.includes("speak:b")).toBe(true);
  });

  it("retries a piece the engine silently ignored, then wakes the engine, and recovers", () => {
    const r = rig((call, _t, h) => { if (call >= 3) { h.onStart(); h.onDone(); } });
    r.q.play(["hello there"]);
    r.advance(START_WAIT_MS * 4 + 2000);
    expect(r.log.filter((l) => l.startsWith("speak:")).length).toBe(3);
    expect(r.log.includes("wake")).toBe(true);
    expect(r.finished).toEqual([false]);
  });

  it("gives up cleanly (no freeze) when nothing can be spoken", () => {
    const r = rig(() => undefined);
    r.q.play(["hello"]);
    r.advance((START_WAIT_MS + GAP_AFTER_STOP_MS) * (MAX_ATTEMPTS + 1));
    expect(r.finished).toEqual([true]);
    expect(r.q.speaking).toBe(false);
  });

  it("skips a bad later piece instead of going silent for the rest", () => {
    const r = rig((_c, text, h) => { if (text === "bad") return; h.onStart(); h.onDone(); });
    r.q.play(["good one", "bad", "good two"]);
    r.advance((START_WAIT_MS + GAP_AFTER_STOP_MS) * (MAX_ATTEMPTS + 2));
    expect(r.log.some((l) => l.startsWith("speak:good two"))).toBe(true);
    expect(r.finished).toEqual([false]);
  });

  it("recovers from an engine error on the first try using the plain voice", () => {
    const r = rig((call, _t, h) => { if (call === 1) h.onError(); else { h.onStart(); h.onDone(); } });
    r.q.play(["hello"]);
    r.advance(1000);
    expect(r.log.includes("speak:hello:plain")).toBe(true);
    expect(r.finished).toEqual([false]);
  });

  it("detects a voice that started and then froze", () => {
    const r = rig((call, _t, h) => { h.onStart(); if (call > 1) h.onDone(); });
    r.q.play(["a sentence."]);
    r.advance(pieceBudgetMs("a sentence.") + 2000);
    expect(r.finished).toEqual([false]);
    expect(r.log.filter((l) => l.startsWith("speak:")).length).toBe(2);
  });

  it("stop() is silent and a replaced run is ignored", () => {
    const r = rig(() => undefined);
    r.q.play(["first"]);
    r.q.stop();
    r.advance(30000);
    expect(r.finished).toEqual([]);
    expect(r.q.speaking).toBe(false);
  });

  it("budget grows with length", () => {
    expect(pieceBudgetMs("x".repeat(400)) > pieceBudgetMs("x")).toBe(true);
  });
});
