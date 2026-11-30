import { describe, expect, it } from "vitest";
import { narrationPlan } from "../shared/narration";

describe("spoken progress", () => {
  it("waits a moment before speaking about a tool", () => {
    expect(narrationPlan("tool", "Opening the zip…", 0)).toEqual({ delayMs: 2500, line: "One moment. Opening the zip." });
    expect(narrationPlan("tool", "Searching the web", 1)).toEqual({ delayMs: 2500, line: "Still on it. Searching the web." });
  });
  it("speaks when the model itself is slow", () => {
    expect(narrationPlan("thinking", undefined, 0)).toEqual({ delayMs: 7000, line: "One moment." });
    expect(narrationPlan("thinking", undefined, 1)?.line).toBe("Still on it.");
  });
  it("never speaks more than twice or for the generic label", () => {
    expect(narrationPlan("tool", "Opening the zip", 2)).toBeNull();
    expect(narrationPlan("thinking", undefined, 2)).toBeNull();
    expect(narrationPlan("tool", "Working…", 0)).toBeNull();
    expect(narrationPlan("tool", "", 0)).toBeNull();
  });
});
