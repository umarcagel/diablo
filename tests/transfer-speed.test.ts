import { describe, expect, it } from "vitest";
import { nextSample, speedText, timeLeft } from "../shared/transfer-speed";

describe("transfer speed", () => {
  it("starts empty, then smooths", () => {
    const a = nextSample(null, 1000, 0, "f");
    expect(a.bps).toBe(0);
    const b = nextSample(a, 2000, 1_000_000, "f");
    expect(Math.round(b.bps)).toBe(1_000_000);
    const c = nextSample(b, 3000, 3_000_000, "f");
    expect(Math.round(c.bps)).toBe(1_300_000);
  });
  it("restarts for a new file or a smaller count", () => {
    const a = nextSample(nextSample(null, 0, 0, "f"), 1000, 500_000, "f");
    expect(nextSample(a, 2000, 10, "g").bps).toBe(0);
    expect(nextSample(a, 2000, 10, "f").bps).toBe(0);
  });
  it("writes a short line", () => {
    const s = { t: 0, done: 10_000_000, bps: 2_000_000, name: "f" };
    expect(speedText(s, 130_000_000)).toBe("2.0 MB/s · about 1 min left");
    expect(speedText({ ...s, bps: 10 }, 5)).toBe("");
    expect(speedText(null, 5)).toBe("");
  });
  it("time words", () => {
    expect(timeLeft(4)).toBe("a few seconds left");
    expect(timeLeft(42)).toBe("about 40 seconds left");
    expect(timeLeft(3700)).toBe("about 1 h 2 min left");
  });
});
