import { describe, expect, it } from "vitest";
import { docText } from "../shared/docs";

describe("document text", () => {
  it("joins Word headings, paragraphs, lists and tables", () => {
    const t = docText({ kind: "docx", blocks: [{ t: "h", x: "Plan" }, { t: "li", x: "Buy rice" }, { t: "tbl", rows: [["a", ""], ["b", "c"]] }, { t: "p", x: "  " }] });
    expect(t).toBe("Plan\n- Buy rice\na\nb, c");
  });
  it("lists sheets and slides", () => {
    expect(docText({ kind: "xlsx", sheets: [{ name: "S1", rows: [["x", "1"], ["", ""]] }] })).toBe("S1\nx, 1");
    expect(docText({ kind: "pptx", slides: [{ n: 1, lines: ["Hello", " "] }] })).toBe("Slide 1\nHello");
  });
  it("cuts very long text", () => {
    expect(docText({ kind: "docx", blocks: [{ t: "p", x: "a".repeat(100) }] }, 10).length).toBe(10);
  });
});
