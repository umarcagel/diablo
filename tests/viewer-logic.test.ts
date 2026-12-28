import { describe, expect, it } from "vitest";
import { cleanResume, clampSeek, clock, isWide, withPosition } from "../shared/viewer-logic";

describe("viewer logic", () => {
  it("remembers a position, forgets near the start or end", () => {
    let m = withPosition({}, "a.mp4", 42.7, 600);
    expect(m["a.mp4"]).toBe(42);
    m = withPosition(m, "a.mp4", 597, 600);
    expect(m["a.mp4"]).toBeUndefined();
    expect(withPosition({}, "b.mp4", 3, 600)["b.mp4"]).toBeUndefined();
  });
  it("cleans bad data", () => {
    expect(cleanResume({ a: 5, b: "x", c: -1 })).toEqual({ a: 5 });
    expect(cleanResume(null)).toEqual({});
  });
  it("wide and seek and clock", () => {
    expect(isWide(1920, 1080)).toBe(true);
    expect(isWide(1080, 1920)).toBe(false);
    expect(clampSeek(5, -10, 100)).toBe(0);
    expect(clampSeek(95, 10, 100)).toBe(100);
    expect(clock(3725)).toBe("1:02:05");
    expect(clock(65)).toBe("1:05");
  });
});
