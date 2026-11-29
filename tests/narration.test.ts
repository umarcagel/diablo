import { describe, expect, it } from "vitest";
import { narrationLine } from "../shared/narration";

describe("spoken progress", () => {
  it("stays quiet for quick answers", () => {
    expect(narrationLine("Opening the zip…", 1200, 0)).toBeNull();
  });
  it("speaks once the wait is long", () => {
    expect(narrationLine("Opening the zip…", 6000, 0)).toBe("One moment. Opening the zip.");
    expect(narrationLine("Searching the web", 9000, 1)).toBe("Still on it. Searching the web.");
  });
  it("never speaks more than twice or for the generic label", () => {
    expect(narrationLine("Opening the zip", 20000, 2)).toBeNull();
    expect(narrationLine("Working…", 20000, 0)).toBeNull();
    expect(narrationLine("", 20000, 0)).toBeNull();
  });
});
