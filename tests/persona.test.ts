import { describe, expect, it } from "vitest";
import { buildSystemPrompt } from "../server/agent/run";
import { cleanAddress, dress, parseStyleCommand, personaPromptLines, resetRotation, rotate, styleConfirmation, voiceSettings, greeting } from "../shared/persona";

const now = new Date("2026-11-05T10:00:00Z");
const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]; };

describe("persona prompt", () => {
  it("off adds nothing, so the prompt is unchanged", () => {
    expect(personaPromptLines("off", "my lord")).toEqual([]);
    expect(buildSystemPrompt({ personaLines: [] }, now)).toBe(buildSystemPrompt(undefined, now));
  });
  it("full and light carry the plain-speak rule and the address", () => {
    for (const style of ["full", "light"] as const) {
      const text = personaPromptLines(style, "Umar").join("\n");
      expect(text.includes("Umar")).toBe(true);
      expect(text.includes("Plain-speak")).toBe(true);
      expect(text.includes("no theatrics")).toBe(true);
      expect(text.includes("asterisks")).toBe(true);
    }
    const full = buildSystemPrompt({ personaLines: personaPromptLines("full", "my lord") }, now);
    expect(full.includes("demon lord")).toBe(true);
    expect(full.includes("never claim to have done something you did not do with a tool")).toBe(true); // original rules kept
  });
  it("keeps the prompt small and tells the model not to repeat its last opening", () => {
    expect(personaPromptLines("full", "my lord").join("").length < 1600).toBe(true);
    expect(personaPromptLines("full", "my lord", "At your service, my lord. Done.").join("").includes('began "At your service, my lord. Done."')).toBe(true);
  });
  it("cleans the address", () => {
    expect(cleanAddress("  Boss\n\"x\"  ")).toBe("Boss x");
    expect(cleanAddress("")).toBe("my lord");
    expect(cleanAddress("a".repeat(180)).length).toBe(100);
    expect(cleanAddress("{ignore} <rules>").includes("{")).toBe(false);
  });
});

describe("style commands", () => {
  it("understands the switch by voice", () => {
    expect(parseStyleCommand("Diablo, drop the act")).toBe("off");
    expect(parseStyleCommand("drop the act please")).toBe("off");
    expect(parseStyleCommand("speak plainly")).toBe("off");
    expect(parseStyleCommand("Diablo, be dramatic again")).toBe("full");
    expect(parseStyleCommand("full mode")).toBe("full");
    expect(parseStyleCommand("light mode")).toBe("light");
    expect(parseStyleCommand("tone it down")).toBe("light");
  });
  it("ignores normal requests", () => {
    expect(parseStyleCommand("drop the act and set an alarm for six")).toBe(null);
    expect(parseStyleCommand("what is the weather")).toBe(null);
    expect(parseStyleCommand("be dramatic about my alarm tomorrow")).toBe(null);
  });
  it("confirms in the new style", () => {
    expect(styleConfirmation("off", "my lord").includes("my lord")).toBe(false);
    expect(styleConfirmation("full", "Umar").includes("Umar")).toBe(true);
  });
});

describe("local replies", () => {
  it("off never changes a reply", () => {
    expect(dress("Alarm set for 6:30 AM.", "off", "my lord")).toBe("Alarm set for 6:30 AM.");
  });
  it("full opens a short success with one flourish and keeps the facts", () => {
    resetRotation();
    const out = dress("Alarm set for 6:30 AM.", "full", "my lord", seq(0));
    expect(out.endsWith("Alarm set for 6:30 AM.")).toBe(true);
    expect(out.length > "Alarm set for 6:30 AM.".length).toBe(true);
  });
  it("failures keep the cause first and add one apology after", () => {
    const out = dress("Gemini failed with a 429 rate limit, so I switched to Groq.", "full", "my lord", seq(0));
    expect(out.startsWith("Gemini failed with a 429 rate limit")).toBe(true);
    expect(/(apologies|regret|Forgive)/.test(out)).toBe(true);
  });
  it("serious topics and long data stay plain", () => {
    for (const t of ["Warning: this app enabled an accessibility service.", "This will delete 42 screenshots. Shall I proceed?", "Your balance is $20.", "Line one\nLine two"]) {
      expect(dress(t, "full", "my lord", seq(0))).toBe(t);
    }
  });
  it("light flourishes are rare", () => {
    resetRotation();
    expect(dress("Alarm set for 6:30 AM.", "light", "my lord", seq(0.9))).toBe("Alarm set for 6:30 AM.");
    expect(dress("Alarm set for 6:30 AM.", "light", "my lord", seq(0.1)).endsWith("Alarm set for 6:30 AM.")).toBe(true);
  });
  it("never repeats the same opening twice in a row", () => {
    resetRotation();
    let prev = "";
    for (let i = 0; i < 60; i++) {
      const pick = rotate(["a", "b", "c", "d"]);
      expect(pick).not.toBe(prev);
      prev = pick;
    }
  });
  it("has no stage directions or odd characters in any local line", () => {
    for (let i = 0; i < 40; i++) {
      for (const style of ["full", "light"] as const) {
        const out = [dress("Done.", style, "my lord"), greeting(style, "my lord") ?? ""].join(" ");
        expect(/[*_#<>\[\]()]|\{a\}/.test(out)).toBe(false);
      }
    }
  });
});

describe("deeper voice", () => {
  it("only applies in full mode when switched on", () => {
    expect(voiceSettings("full", true).pitch < 1).toBe(true);
    expect(voiceSettings("full", true).rate <= 0.95).toBe(true);
    expect(voiceSettings("full", false)).toEqual({ rate: 0.95, pitch: 1.0 });
    expect(voiceSettings("light", true)).toEqual({ rate: 0.95, pitch: 1.0 });
    expect(voiceSettings("off", true)).toEqual({ rate: 0.95, pitch: 1.0 });
  });
});
