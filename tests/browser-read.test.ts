import { describe, expect, it } from "vitest";
import { addSaved, findJs, pageAsNote, pageFileName, parsePageText, parseSaved, worthRemembering } from "../shared/browser-read";

describe("page text", () => {
  it("parses what the page returns, even when encoded twice", () => {
    const o = JSON.stringify({ url: "https://a.com/x", title: "Hi", text: " Hello world " });
    expect(parsePageText(o)?.text).toBe("Hello world");
    expect(parsePageText(JSON.stringify(o))?.title).toBe("Hi");
  });
  it("rejects empty or broken results", () => {
    expect(parsePageText(JSON.stringify({ url: "u", title: "", text: "  " }))).toBe(null);
    expect(parsePageText("nope")).toBe(null);
    expect(parsePageText(null)).toBe(null);
  });
  it("makes note text and a safe file name", () => {
    const p = { url: "https://a.com/x", title: 'A: "B"/C', text: "Body" };
    expect(pageAsNote(p)).toBe('A: "B"/C\nhttps://a.com/x\n\nBody');
    expect(pageFileName(p)).toBe("A B C.txt");
    expect(pageFileName({ url: "https://a.com/", title: "", text: "x" })).toBe("a.com.txt");
  });
  it("builds a find command that quotes the word safely", () => {
    expect(findJs('a"b', false)).toContain('"a\\"b"');
    expect(findJs("x", true)).toContain(",true,true)");
  });
});

describe("bookmarks and history lists", () => {
  it("keeps newest first without duplicates and within the limit", () => {
    let l = parseSaved(null);
    l = addSaved(l, { url: "a", title: "A", at: 1 }, 2);
    l = addSaved(l, { url: "b", title: "B", at: 2 }, 2);
    l = addSaved(l, { url: "a", title: "A2", at: 3 }, 2);
    expect(l.map((x) => x.url)).toEqual(["a", "b"]);
    l = addSaved(l, { url: "c", title: "C", at: 4 }, 2);
    expect(l.map((x) => x.url)).toEqual(["c", "a"]);
  });
  it("ignores broken stored data", () => {
    expect(parseSaved("{bad")).toEqual([]);
    expect(parseSaved('[{"url":"x"},{"no":1}]')).toEqual([{ url: "x", title: "", at: 0 }]);
  });
  it("skips blank pages", () => {
    expect(worthRemembering("about:blank")).toBe(false);
    expect(worthRemembering("https://a.com")).toBe(true);
  });
});
