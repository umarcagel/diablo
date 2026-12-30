import { describe, expect, it } from "vitest";
import { addAtt, fmtSize, fmtTime, kindOf, orphanIds, parseMap, removeAtt, safeName, searchAttachments, setAttText, trimSketch, type NoteAtt } from "../shared/note-attachments";

const att = (id: string, extra: Partial<NoteAtt> = {}): NoteAtt => ({ id, kind: "image", name: `${id}.jpg`, uri: "file:///x", mime: "image/jpeg", size: 10, addedAt: "2026-01-01T00:00:00.000Z", ...extra });

describe("note attachments", () => {
  it("knows what kind of file it is", () => {
    expect(kindOf("image/png", "a")).toBe("image");
    expect(kindOf("", "Report.PDF")).toBe("pdf");
    expect(kindOf("audio/mp4", "v")).toBe("audio");
    expect(kindOf("application/zip", "a.zip")).toBe("file");
  });
  it("adds, removes and caps", () => {
    let m = addAtt({}, "n1", att("a"));
    m = addAtt(m, "n1", att("b"));
    expect(m.n1).toHaveLength(2);
    expect(removeAtt(m, "n1", "a").n1.map((a) => a.id)).toEqual(["b"]);
    expect(removeAtt(removeAtt(m, "n1", "a"), "n1", "b").n1).toBeUndefined();
    let full = {};
    for (let i = 0; i < 400; i++) full = addAtt(full, "n", att(`x${i}`));
    expect((full as Record<string, NoteAtt[]>).n).toHaveLength(400); // no limit: every attachment is kept
  });
  it("searches names and the words read from pictures", () => {
    let m = addAtt({}, "n1", att("a", { text: "Total due 5000 naira" }));
    m = addAtt(m, "n2", att("b", { name: "boarding-pass.pdf" }));
    expect(searchAttachments(m, "naira total")).toEqual(["n1"]);
    expect(searchAttachments(m, "boarding")).toEqual(["n2"]);
    expect(searchAttachments(m, "zzz")).toEqual([]);
    expect(setAttText(m, "n2", "b", "hello").n2[0].text).toBe("hello");
  });
  it("finds leftovers of notes that no longer exist", () => {
    const m = addAtt(addAtt({}, "n1", att("a")), "n2", att("b"));
    expect(orphanIds(m, new Set(["n1"]))).toEqual(["n2"]);
  });
  it("ignores junk in storage and formats sizes", () => {
    expect(parseMap({ n: [{ id: 1 }, att("ok")], m: "x" }).n).toHaveLength(1);
    expect(parseMap(null)).toEqual({});
    expect(fmtSize(2048)).toBe("2 KB");
    expect(fmtTime(65000)).toBe("1:05");
    expect(safeName("a/b?.png")).toBe("a_b_.png");
    expect(trimSketch({ w: 1, h: 1, strokes: Array.from({ length: 100_100 }, () => ({ c: "x", w: 1, d: "M0 0" })) }).strokes).toHaveLength(100_000);
  });
});
