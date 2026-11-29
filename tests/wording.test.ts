import { describe, expect, it } from "vitest";
import { failText, WORDS } from "../shared/wording";

describe("wording", () => {
  it("uses the standard words when there is no reason", () => {
    expect(failText()).toBe(WORDS.failed);
    expect(failText("  ")).toBe(WORDS.failed);
  });
  it("keeps a reason and makes it a sentence", () => {
    expect(failText("Not enough space")).toBe("Not enough space.");
    expect(failText("Not enough space.")).toBe("Not enough space.");
  });
});
