import { describe, expect, it } from "vitest";
import { childrenOf, parentPrefix, rowHint, selectionTotals, type ArchiveEntry } from "../shared/archive-view";

const E: ArchiveEntry[] = [
  { name: "readme.txt", size: 100, dir: false },
  { name: "photos/a.jpg", size: 2048, dir: false },
  { name: "photos/b.jpg", size: 1024, dir: false },
  { name: "photos/2024/c.jpg", size: 500, dir: false },
  { name: "docs", size: 0, dir: true },
  { name: "docs/x.pdf", size: 300, dir: false },
  { name: "win\\sub\\y.txt", size: 10, dir: false },
];

describe("archive folders", () => {
  it("lists the top level with folders first, even when only files name the folder", () => {
    const top = childrenOf(E, "");
    expect(top.map((r) => r.name)).toEqual(["docs", "photos", "win", "readme.txt"]);
    const photos = top.find((r) => r.name === "photos")!;
    expect(photos.dir).toBe(true);
    expect(photos.count).toBe(3);
    expect(photos.size).toBe(3572);
  });
  it("steps into a folder and back out", () => {
    const inside = childrenOf(E, "photos");
    expect(inside.map((r) => r.name)).toEqual(["2024", "a.jpg", "b.jpg"]);
    expect(inside[1].path).toBe("photos/a.jpg");
    expect(parentPrefix("photos/2024")).toBe("photos");
    expect(parentPrefix("photos")).toBe("");
  });
  it("copes with backslashes and trailing slashes", () => {
    expect(childrenOf(E, "win/").map((r) => r.name)).toEqual(["sub"]);
    expect(childrenOf(E, "win\\sub").map((r) => r.name)).toEqual(["y.txt"]);
  });
  it("describes rows and selections", () => {
    expect(rowHint({ name: "a", path: "a", dir: true, size: 2048, count: 1 })).toContain("1 file");
    expect(selectionTotals(E, ["photos", "readme.txt"])).toEqual({ files: 4, bytes: 3672 });
    expect(selectionTotals(E, [])).toEqual({ files: 0, bytes: 0 });
  });
});
