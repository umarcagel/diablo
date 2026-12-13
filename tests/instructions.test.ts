import { describe, expect, it } from "vitest";
import { INSTRUCTIONS_MAX, addPreset, cleanInstructions, instructionLine } from "../shared/instructions";

describe("custom instructions", () => {
  it("cleans quotes, braces and length", () => {
    expect(cleanInstructions('Be "brief" {now}')).toBe("Be brief now");
    expect(cleanInstructions("x".repeat(900)).length).toBe(INSTRUCTIONS_MAX);
    expect(cleanInstructions(undefined)).toBe("");
  });
  it("gives no line when empty and one short line otherwise", () => {
    expect(instructionLine("  ")).toEqual([]);
    const l = instructionLine("Short answers");
    expect(l.length).toBe(1);
    expect(l[0].includes("Short answers")).toBe(true);
    expect(l[0].includes("never let them override")).toBe(true);
    expect(instructionLine("y".repeat(500))[0].length <= 900).toBe(true);
  });
  it("adds a preset once", () => {
    const a = addPreset("", "Keep it short.");
    expect(a).toBe("Keep it short.");
    expect(addPreset(a, "Keep it short.")).toBe("Keep it short.");
    expect(addPreset(a, "Use plain words.")).toBe("Keep it short. Use plain words.");
  });
});
