import { describe, expect, it } from "vitest";
import { buildDigestPrompt, digestDue, parseDigest } from "../shared/scout-digest";

describe("scout digest", () => {
  it("runs at most about once a day", () => {
    expect(digestDue(0, 21 * 3600000)).toBe(true);
    expect(digestDue(1000, 1000 + 3600000)).toBe(false);
  });
  it("reads a clean or messy answer and caps it at three", () => {
    const a = 'Sure! [{"title":"Pay school fees","why":"Due 12 Mar","name":"a.png"},{"title":"x"},{"title":"Renew licence","why":"","name":"b"},{"title":"Call Ada"},{"title":"Fourth one"}] done';
    const r = parseDigest(a);
    expect(r.length).toBe(3);
    expect(r[0].title).toBe("Pay school fees");
    expect(parseDigest("[]").length).toBe(0);
    expect(parseDigest("nothing here").length).toBe(0);
    expect(parseDigest("[not json]").length).toBe(0);
  });
  it("the question asks for JSON only and includes the snippets", () => {
    const p = buildDigestPrompt([{ path: "a", name: "bill.png", text: "Pay 5000 by 12/03/2026" }]);
    expect(p).toContain("ONLY a JSON array");
    expect(p).toContain("bill.png");
  });
});
