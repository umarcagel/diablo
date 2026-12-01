import { describe, expect, it } from "vitest";
import { coverageLine, describeSearch, parseResult, rankTextHits, scoreText, snippetAround, toNativeOptions } from "../shared/phone-search";

describe("phone-wide search", () => {
  it("turns options into what the phone expects", () => {
    const o = JSON.parse(toNativeOptions({ q: "solar invoice", kind: "document", minMb: 2, days: 30, where: "content", sort: "new", limit: 500 }));
    expect(o.minBytes).toBe(2 * 1024 * 1024);
    expect(o.sinceDays).toBe(30);
    expect(o.where).toBe("content");
    expect(o.limit).toBe(100);
    expect(JSON.parse(toNativeOptions({ q: "" })).kind).toBe("any");
  });
  it("reads results and rejects garbage", () => {
    expect(parseResult(null)).toBeNull();
    expect(parseResult({ nope: 1 })).toBeNull();
    const r = parseResult({ items: [{ path: "Download/a.pdf", name: "a.pdf", kind: "document", size: 2048, modified: 1700000000000, snippet: "pay by Friday", inText: true }, { name: "no path" }], totalMatches: 5, files: 100, read: 40 });
    expect(r?.items.length).toBe(1);
    expect(r?.totalMatches).toBe(5);
  });
  it("says how much was searched", () => {
    expect(coverageLine({ files: 0, read: 0 })).toContain("listing");
    expect(coverageLine({ files: 1000, read: 1000 })).toContain("inside and out");
    expect(coverageLine({ files: 12400, read: 9800 })).toContain("9,800");
  });
  it("describes results with snippets and a coverage note", () => {
    const r = parseResult({ items: [{ path: "Download/bill.png", name: "bill.png", kind: "image", size: 1024, modified: 1700000000000, label: "invoice", snippet: "Amount due 5,000" }], totalMatches: 1, files: 10, read: 5 })!;
    const t = describeSearch(r);
    expect(t).toContain("Download/bill.png");
    expect(t).toContain("Amount due");
    expect(t).toContain("5 have been read");
    expect(describeSearch({ items: [], totalMatches: 0, mode: "words", files: 10, read: 10, terms: [] })).toContain("Nothing found");
  });
  it("matches notes and tasks by word start, all words required", () => {
    expect(scoreText("sola inv", "Solar invoice", "")).toBeGreaterThan(0);
    expect(scoreText("solar rent", "Solar invoice", "")).toBe(0);
    expect(scoreText("", "x", "y")).toBe(0);
    const hits = rankTextHits("rent", [{ id: "1", t: "Pay rent", b: "" }, { id: "2", t: "Groceries", b: "buy rice, rent a car" }, { id: "3", t: "Nothing", b: "" }], (x) => ({ title: x.t, body: x.b }));
    expect(hits.map((h) => h.id)).toEqual(["1", "2"]);
    expect(snippetAround("rice", "buy some rice and beans today")).toContain("rice");
  });
});
