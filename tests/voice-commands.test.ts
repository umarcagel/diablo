import { describe, expect, it } from "vitest";
import { chunkForSpeech, parseVoiceCommand } from "../shared/voice-commands";

describe("voice commands", () => {
  it("recognises whole-utterance stop and repeat", () => {
    expect(parseVoiceCommand("Stop.")).toBe("stop");
    expect(parseVoiceCommand("Hey Diablo, stop please")).toBe("stop");
    expect(parseVoiceCommand("Repeat that")).toBe("repeat");
    expect(parseVoiceCommand("say that again!")).toBe("repeat");
  });
  it("does not hijack longer requests", () => {
    expect(parseVoiceCommand("stop the timer and tell me a joke")).toBe("none");
    expect(parseVoiceCommand("repeat the numbers after me one two three")).toBe("none");
    expect(parseVoiceCommand("continue")).toBe("none");
  });
});

describe("speech chunking", () => {
  it("keeps short replies whole", () => {
    expect(chunkForSpeech("Hello there.")).toEqual(["Hello there."]);
  });
  it("splits long replies at sentence boundaries within the limit", () => {
    const text = Array.from({ length: 40 }, (_, i) => `This is sentence number ${i}.`).join(" ");
    const chunks = chunkForSpeech(text, 200);
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.length <= 200).toBe(true);
    expect(chunks.join(" ").replace(/\s+/g, " ")).toBe(text);
  });
  it("splits one enormous sentence", () => {
    const chunks = chunkForSpeech("word ".repeat(500), 100);
    for (const c of chunks) expect(c.length <= 100).toBe(true);
  });
  it("returns nothing for empty text", () => {
    expect(chunkForSpeech("   ")).toEqual([]);
  });
});
