import { describe, expect, it } from "vitest";
import { DEFAULT_EFFORT, EFFORTS, effortSteps, isEffort, turnSteps } from "../shared/effort";

describe("effort", () => {
  it("each level allows more steps than the one before", () => {
    for (let i = 1; i < EFFORTS.length; i++) expect(EFFORTS[i].steps).toBeGreaterThan(EFFORTS[i - 1].steps);
  });
  it("the default is the recommended level", () => {
    expect(EFFORTS.find((e) => e.recommended)?.id).toBe(DEFAULT_EFFORT);
    expect(effortSteps(DEFAULT_EFFORT)).toBeGreaterThan(6);
  });
  it("unknown values fall back to medium", () => {
    expect(isEffort("max")).toBe(true);
    expect(isEffort("huge")).toBe(false);
    expect(effortSteps(undefined)).toBe(effortSteps("medium"));
  });
  it("browsing uses the larger of effort and the browser limit", () => {
    expect(turnSteps("low", true, 40)).toBe(40);
    expect(turnSteps("max", true, 40)).toBe(120);
    expect(turnSteps("low", false, 40)).toBe(6);
  });
});
