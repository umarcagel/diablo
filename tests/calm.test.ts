import { describe, expect, it } from "vitest";
import { calm, setIfChanged, touched } from "../lib/calm";

describe("calm", () => {
  it("is calm until a touch, then waits", () => {
    expect(calm()).toBe(true);
    touched();
    expect(calm()).toBe(false);
    expect(calm(-1)).toBe(true);
  });
  it("keeps the same state when nothing changed", () => {
    let cur: { a: number }[] = [{ a: 1 }];
    const set = (f: (c: { a: number }[]) => { a: number }[]) => { cur = f(cur); };
    const before = cur;
    setIfChanged(set as never, [{ a: 1 }]);
    expect(cur === before).toBe(true);
    setIfChanged(set as never, [{ a: 2 }]);
    expect(cur[0].a).toBe(2);
  });
});
