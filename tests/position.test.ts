import { describe, expect, it } from "vitest";
import { parsePositions, setPosition } from "../shared/position";

describe("remembering positions", () => {
  it("keeps, replaces and forgets", () => {
    let m = setPosition({}, "a", 500, 1);
    expect(m.a.y).toBe(500);
    m = setPosition(m, "a", 900.4, 2);
    expect(m.a).toEqual({ y: 900, at: 2 });
    m = setPosition(m, "a", 0, 3);
    expect(m.a).toBeUndefined();
  });
  it("keeps only the most recent ones", () => {
    let m = {};
    for (let i = 0; i < 10; i++) m = setPosition(m, `k${i}`, 100 + i, i, 4);
    expect(Object.keys(m).sort()).toEqual(["k6", "k7", "k8", "k9"]);
  });
  it("ignores junk", () => {
    expect(parsePositions({ a: { y: 5, at: 1 }, b: "x", c: { y: "no" } })).toEqual({ a: { y: 5, at: 1 } });
    expect(parsePositions(null)).toEqual({});
  });
});
