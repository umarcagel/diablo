import { describe, expect, it } from "vitest";
import { limitLabel, parseSnooze, snoozeAllowed } from "../shared/snooze";

describe("snooze rules", () => {
  it("reads and defaults", () => {
    expect(parseSnooze("15,3")).toEqual({ minutes: 15, max: 3 });
    expect(parseSnooze("7,9")).toEqual({ minutes: 10, max: 0 });
    expect(parseSnooze(undefined)).toEqual({ minutes: 10, max: 0 });
  });
  it("limits", () => {
    expect(snoozeAllowed(5, 0)).toBe(true);
    expect(snoozeAllowed(1, 2)).toBe(true);
    expect(snoozeAllowed(2, 2)).toBe(false);
  });
  it("labels", () => {
    expect(limitLabel(0)).toBe("No limit");
    expect(limitLabel(1)).toBe("Once");
    expect(limitLabel(3)).toBe("3 times");
  });
});
