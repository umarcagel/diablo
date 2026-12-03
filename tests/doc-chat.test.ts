import { describe, expect, it } from "vitest";
import { docChatNote, pagesForQuestion, splitPages, terms } from "../shared/doc-chat";

describe("document chat", () => {
  it("PDF text splits on page breaks", () => {
    const r = splitPages("one\fTwo here\f\fthree");
    expect(r.label).toBe("Page");
    expect(r.pages.map((p) => p.n)).toEqual([1, 2, 4]);
  });
  it("other text is cut into parts", () => {
    const text = Array.from({ length: 200 }, (_, i) => `Paragraph number ${i} with some words in it to fill space.`).join("\n");
    const r = splitPages(text);
    expect(r.label).toBe("Part");
    expect(r.pages.length).toBeGreaterThan(2);
    expect(r.pages.every((p) => p.text.length <= 6100)).toBe(true);
  });
  it("a short document goes in whole", () => {
    const r = pagesForQuestion([{ n: 1, text: "alpha" }, { n: 2, text: "beta" }], "Page", "anything");
    expect(r.used).toEqual([1, 2]);
    expect(r.text).toContain("[Page 2]");
  });
  it("a long document sends the first page and the matching pages in order", () => {
    const pages = Array.from({ length: 40 }, (_, i) => ({ n: i + 1, text: `${i === 17 ? "warranty period is twelve months" : "filler words "}`.repeat(i === 17 ? 1 : 60) }));
    const r = pagesForQuestion(pages, "Page", "What is the warranty period?", 3000);
    expect(r.used).toContain(18);
    expect(r.used[0]).toBe(1);
    expect(r.used).toEqual([...r.used].sort((a, b) => a - b));
    expect(r.text.length).toBeLessThanOrEqual(3100);
  });
  it("no match still sends something", () => {
    const pages = Array.from({ length: 40 }, (_, i) => ({ n: i + 1, text: "filler ".repeat(100) }));
    expect(pagesForQuestion(pages, "Page", "zebra", 3000).used.length).toBeGreaterThan(1);
  });
  it("terms drop small words; the note names the pages", () => {
    expect(terms("What is the warranty period?")).toEqual(["warranty", "period"]);
    expect(docChatNote("a.pdf", "Page", [1, 2], 9)).toContain("2 of 9");
  });
});
