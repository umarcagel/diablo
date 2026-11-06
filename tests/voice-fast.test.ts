import { describe, expect, it } from "vitest";
import { chunkForSpeech, chunkForSpeechFast } from "../shared/voice-commands";
import { voiceSettings } from "../shared/persona";

describe("fast-start speech", () => {
  it("keeps short replies whole", () => {
    expect(chunkForSpeechFast("Done, my lord.")).toEqual(["Done, my lord."]);
    expect(chunkForSpeechFast("   ")).toEqual([]);
  });
  it("starts with a short first sentence", () => {
    const text = "At your service, my lord. " + "Here is the long answer that goes on and on about inverters and prices in Nigeria. ".repeat(8);
    const c = chunkForSpeechFast(text);
    expect(c[0]).toBe("At your service, my lord.");
    expect(c.length).toBeGreaterThan(1);
    expect(c.every((x) => x.length <= 400)).toBe(true);
  });
  it("cuts a long first sentence at a word", () => {
    const c = chunkForSpeechFast("word ".repeat(100));
    expect(c[0].length <= 120).toBe(true);
    expect(c[0].endsWith("word")).toBe(true);
  });
  it("loses no text", () => {
    const text = "One. Two is a bit longer than one. " + "Three three three three three. ".repeat(40);
    const joined = chunkForSpeechFast(text).join(" ").replace(/\s+/g, " ");
    expect(joined).toBe(text.replace(/\s+/g, " ").trim());
    expect(chunkForSpeech(text).length).toBeGreaterThan(0);
  });
  it("keeps the deeper voice close to normal so it starts quickly", () => {
    const v = voiceSettings("full", true);
    expect(v.rate >= 0.9).toBe(true);
    expect(v.pitch >= 0.8).toBe(true);
  });
});
