import { describe, expect, it } from "vitest";
import { GRATITUDE, LONG_LINES, MINDFUL, POEMS, PROVERBS, QUOTES, RIDDLES, SONGS, STORIES, assembleBank } from "../shared/alarm-content";
import { INTENSITIES, MELODIES, exitNotice, parseStyle } from "../shared/alarm-style";

const all = () => [...Object.values(LONG_LINES).flatMap((v) => v.flat()), ...POEMS, ...SONGS, ...QUOTES, ...MINDFUL, ...STORIES, ...RIDDLES, ...GRATITUDE, ...PROVERBS];

describe("spoken content library", () => {
  it("is at least five times the original 124 items, with no duplicates", () => {
    const items = all();
    expect(items.length >= 620).toBe(true);
    expect(new Set(items.map((s) => s.toLowerCase().trim())).size).toBe(items.length);
  });
  it("is clean spoken text", () => {
    for (const s of all()) {
      expect(/[*#_`<>\\]|https?:|\(|\)/.test(s)).toBe(false);
      expect(s.length > 60 && s.length < 900).toBe(true);
      expect((s.match(/\{time\}/g) ?? []).length <= 1).toBe(true);
    }
  });
  it("gives each persona a deep pool at every stage", () => {
    for (const p of Object.values(LONG_LINES)) {
      expect(p[0].length >= 28).toBe(true);
      expect(p[1].length >= 19).toBe(true);
      expect(p[2].length >= 14).toBe(true);
    }
  });
  it("builds a 14 item bank without repeats", () => {
    for (let k = 0; k < 20; k++) {
      const bank = assembleBank({ alarmId: `a${k}`, time: "6:30 AM", size: 14 });
      expect(bank.length).toBe(14);
      expect(new Set(bank).size).toBe(14);
    }
  });
});

describe("alarm style", () => {
  it("has three levels with Firm as the default and twelve melodies", () => {
    expect(INTENSITIES.map((i) => i.label).join(",")).toBe("Calm,Firm,Aggressive");
    expect(MELODIES.length).toBe(12);
    expect(new Set(MELODIES.map((m) => m.n)).size).toBe(12);
  });
  it("parses the native style text safely", () => {
    expect(parseStyle("2,5")).toEqual({ intensity: 2, melody: 5 });
    expect(parseStyle("junk")).toEqual({ intensity: 1, melody: 0 });
    expect(parseStyle("1,99")).toEqual({ intensity: 1, melody: 0 });
    expect(parseStyle(undefined)).toEqual({ intensity: 1, melody: 0 });
  });
  it("only explains a force stop", () => {
    expect(exitNotice("force_stop")?.includes("force-stopped")).toBe(true);
    expect(exitNotice("crash")).toBe(null);
  });
});
