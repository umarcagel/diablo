import { describe, expect, it } from "vitest";
import { emptyHistory, findAll, nextMatch, redo, remember, replaceAll, replaceAt, undo } from "../shared/text-edit";

describe("find and replace", () => {
  it("finds every match, ignoring case unless asked", () => {
    expect(findAll("Cat cat CAT", "cat")).toEqual([0, 4, 8]);
    expect(findAll("Cat cat CAT", "cat", true)).toEqual([4]);
    expect(findAll("abc", "")).toEqual([]);
    expect(findAll("aaaa", "aa")).toEqual([0, 2]);
  });
  it("moves to the next match and wraps round", () => {
    const m = [3, 10, 20];
    expect(nextMatch(m, 0)).toBe(3);
    expect(nextMatch(m, 11)).toBe(20);
    expect(nextMatch(m, 21)).toBe(3);
    expect(nextMatch([], 0)).toBeNull();
  });
  it("replaces one or all", () => {
    expect(replaceAt("hello world", 6, 5, "there")).toBe("hello there");
    expect(replaceAll("a-b-a", "a", "xx")).toEqual({ text: "xx-b-xx", count: 2 });
    expect(replaceAll("abc", "z", "y")).toEqual({ text: "abc", count: 0 });
    expect(replaceAll("Aa", "a", "b").text).toBe("bb");
  });
});

describe("undo and redo", () => {
  it("steps back and forward, and a new edit clears redo", () => {
    let h = emptyHistory();
    h = remember(h, "a", "ab");
    h = remember(h, "ab", "abc");
    const u1 = undo(h, "abc")!;
    expect(u1.text).toBe("ab");
    const u2 = undo(u1.history, "ab")!;
    expect(u2.text).toBe("a");
    expect(undo(u2.history, "a")).toBeNull();
    const r = redo(u2.history, "a")!;
    expect(r.text).toBe("ab");
    const h2 = remember(r.history, "ab", "abX");
    expect(redo(h2, "abX")).toBeNull();
  });
  it("ignores no-change and keeps every step", () => {
    const h = emptyHistory();
    expect(remember(h, "a", "a")).toBe(h);
    let x = h;
    for (let i = 0; i < 2_050; i++) x = remember(x, `t${i}`, `t${i + 1}`);
    expect(x.past.length).toBe(2_050);
  });
});
