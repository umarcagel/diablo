import { describe, expect, it } from "vitest";
import { colLetter, docKind, FONT_STEPS, pageHeight, step, widest } from "../shared/docs";

describe("document viewer helpers", () => {
  it("knows which files open inside Diablo", () => {
    expect(docKind("a.PDF")).toBe("pdf");
    expect(docKind("cv.docx")).toBe("docx");
    expect(docKind("b.xlsx")).toBe("xlsx");
    expect(docKind("c.pptx")).toBe("pptx");
    expect(docKind("old.doc")).toBe("docx");
    expect(docKind("noext")).toBe(null);
  });
  it("steps through sizes without leaving the list", () => {
    expect(step(FONT_STEPS, 13, -1)).toBe(13);
    expect(step(FONT_STEPS, 13, 1)).toBe(15);
    expect(step(FONT_STEPS, 24, 1)).toBe(24);
  });
  it("sizes pages from their shape", () => {
    expect(pageHeight([100, 200], 300)).toBe(600);
    expect(pageHeight(undefined, 595)).toBe(842);
    expect(pageHeight([0, 0], 595)).toBe(842);
  });
  it("names spreadsheet columns", () => {
    expect(colLetter(0)).toBe("A");
    expect(colLetter(25)).toBe("Z");
    expect(colLetter(26)).toBe("AA");
    expect(colLetter(27)).toBe("AB");
  });
  it("finds the widest row", () => {
    expect(widest([["a"], ["a", "b", "c"], []])).toBe(3);
    expect(widest([])).toBe(0);
  });
});
