import { describe, expect, it } from "vitest";
import { ASK_MODES, modeProvider, modeSteps } from "../shared/ask-mode";

describe("ask mode", () => {
  it("steps", () => {
    expect(modeSteps("auto", 15)).toBe(15);
    expect(modeSteps("quick", 15)).toBe(6);
    expect(modeSteps("quick", 3)).toBe(3);
    expect(modeSteps("deep", 15)).toBe(30);
    expect(modeSteps("deep", 60)).toBe(60);
    expect(modeSteps("private", 60)).toBe(2);
  });
  it("provider falls back to the one in settings", () => {
    expect(modeProvider("quick", ["groq", "gemini"], "mistral")).toBe("groq");
    expect(modeProvider("quick", ["mistral"], "mistral")).toBe("mistral");
    expect(modeProvider("deep", ["gemini", "groq"], "groq")).toBe("gemini");
    expect(modeProvider("auto", ["gemini", "groq"], "groq")).toBe("groq");
  });
  it("private says plainly that the question still goes to the provider", () => {
    expect(ASK_MODES.find((m) => m.id === "private")?.hint).toContain("still goes");
  });
});
