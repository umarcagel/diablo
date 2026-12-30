import { describe, expect, it } from "vitest";
import { CHECK_HINT, levelOf, noteFor, parseCheckThat } from "../shared/confidence";

describe("confidence", () => {
  it("is quiet when sure and says so when only fairly sure", () => {
    expect(levelOf(0.95)).toBe("high");
    expect(noteFor(0.95)).toBeNull();
    expect(levelOf(0.85)).toBe("medium");
    expect(noteFor(0.85)).toContain(CHECK_HINT);
  });
  it("recognises a request to check", () => {
    for (const t of ["check that", "Are you sure?", "check it again", "double check that", "ask an AI again", "really?"]) expect(parseCheckThat(t)).toBe(true);
    for (const t of ["check my battery", "are you sure about the alarm at 7 tomorrow", "set an alarm"]) expect(parseCheckThat(t)).toBe(false);
  });
});
