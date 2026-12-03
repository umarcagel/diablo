import { describe, expect, it } from "vitest";
import { headings, insertBlock, onTyping, parseBlocks, parseInline, plainText, snippetOf, toggleCheck, toggleInline, toggleLine } from "../shared/note-format";

describe("inline", () => {
  it("marks, links and nesting", () => {
    expect(parseInline("a **bold** and *it* ==hi== ~~x~~ ++u++")).toEqual([
      { t: "a " }, { t: "bold", b: true }, { t: " and " }, { t: "it", i: true }, { t: " " }, { t: "hi", m: true }, { t: " " }, { t: "x", s: true }, { t: " " }, { t: "u", u: true },
    ]);
    expect(parseInline("**a *b* c**")).toEqual([{ t: "a ", b: true }, { t: "b", b: true, i: true }, { t: " c", b: true }]);
    expect(parseInline("see [site](https://x.com/a) now")[1]).toEqual({ t: "site", href: "https://x.com/a" });
    const u = parseInline("go to https://x.com/a.");
    expect(u[1]).toEqual({ t: "https://x.com/a", href: "https://x.com/a" });
    expect(u[2]).toEqual({ t: "." });
  });
  it("a lone star is plain text", () => {
    expect(parseInline("2 * 3 = 6")).toEqual([{ t: "2 * 3 = 6" }]);
  });
});

describe("blocks", () => {
  it("reads each kind", () => {
    const b = parseBlocks("# Title\n\n- one\n  - sub\n1. first\n- [ ] todo\n- [x] done\n> quote\n---\n```\ncode here\n```\n| a | b |\n| --- | --- |\n| 1 | 2 |\nplain");
    expect(b.map((x) => x.k)).toEqual(["h", "gap", "li", "li", "li", "check", "check", "quote", "hr", "code", "table", "p"]);
    expect((b[3] as { depth: number }).depth).toBe(1);
    expect((b[6] as { done: boolean }).done).toBe(true);
    expect((b[9] as { text: string }).text).toBe("code here");
    const t = b[10] as { rows: string[][]; header: boolean };
    expect(t.rows).toEqual([["a", "b"], ["1", "2"]]);
    expect(t.header).toBe(true);
  });
  it("ticks a checkbox", () => {
    expect(toggleCheck("x\n- [ ] a", 1)).toBe("x\n- [x] a");
    expect(toggleCheck("- [x] a", 0)).toBe("- [ ] a");
    expect(toggleCheck("plain", 0)).toBe("plain");
  });
  it("headings for a table of contents", () => {
    expect(headings("a\n# One\nb\n## Two")).toEqual([{ level: 1, text: "One", line: 1 }, { level: 2, text: "Two", line: 3 }]);
  });
});

describe("previews", () => {
  it("strips markers", () => {
    expect(plainText("# Hi\n- [x] **done** it\n---")).toBe("Hi\ndone it");
    expect(snippetOf({ title: "T", text: "# Hi\nthere" })).toBe("Hi there");
    expect(snippetOf({ text: "First line\nsecond *line*" })).toBe("second line");
  });
});

describe("editing", () => {
  it("wraps and unwraps", () => {
    expect(toggleInline({ text: "hello world", start: 6, end: 11 }, "**")).toEqual({ text: "hello **world**", start: 8, end: 13 });
    expect(toggleInline({ text: "hello **world**", start: 8, end: 13 }, "**")).toEqual({ text: "hello world", start: 6, end: 11 });
    expect(toggleInline({ text: "ab", start: 1, end: 1 }, "*")).toEqual({ text: "a**b", start: 2, end: 2 });
  });
  it("turns lines into lists and back", () => {
    expect(toggleLine({ text: "a\nb", start: 0, end: 3 }, "bullet").text).toBe("- a\n- b");
    expect(toggleLine({ text: "- a\n- b", start: 0, end: 7 }, "bullet").text).toBe("a\nb");
    expect(toggleLine({ text: "a\nb", start: 0, end: 3 }, "number").text).toBe("1. a\n2. b");
    expect(toggleLine({ text: "- a", start: 0, end: 3 }, "check").text).toBe("- [ ] a");
    expect(toggleLine({ text: "x", start: 0, end: 0 }, "h2").text).toBe("## x");
    expect(toggleLine({ text: "## x", start: 0, end: 0 }, "h1").text).toBe("# x");
    expect(toggleLine({ text: "# x", start: 0, end: 0 }, "plain").text).toBe("x");
  });
  it("inserts blocks on their own lines", () => {
    expect(insertBlock({ text: "ab", start: 2, end: 2 }, "hr").text).toBe("ab\n---\n");
    const c = insertBlock({ text: "", start: 0, end: 0 }, "code");
    expect(c.text).toBe("```\n\n```\n");
    expect(c.start).toBe(4);
  });
});

describe("typing", () => {
  it("Enter continues a list, an empty item ends it", () => {
    expect(onTyping("- one", "- one\n")).toEqual({ text: "- one\n- ", cursor: 8 });
    expect(onTyping("1. one", "1. one\n")).toEqual({ text: "1. one\n2. ", cursor: 10 });
    expect(onTyping("- [x] one", "- [x] one\n")).toEqual({ text: "- [x] one\n- [ ] ", cursor: 16 });
    expect(onTyping("a\n- ", "a\n- \n")).toEqual({ text: "a\n", cursor: 2 });
    expect(onTyping("plain", "plain\n")).toBeNull();
  });
  it("Enter in the middle of an item splits it", () => {
    expect(onTyping("- onetwo", "- one\ntwo")).toEqual({ text: "- one\n- two", cursor: 8 });
  });
  it("[] becomes a checkbox, *** a divider", () => {
    expect(onTyping("[]", "[] ")).toEqual({ text: "- [ ] ", cursor: 6 });
    expect(onTyping("***", "***\n")).toEqual({ text: "---\n", cursor: 4 });
    expect(onTyping("ab", "a b")).toBeNull();
  });
});
