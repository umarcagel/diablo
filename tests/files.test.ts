import { describe, expect, it } from "vitest";

import {
  addOp,
  canUndo,
  isEditable,
  isFavorite,
  isZip,
  planRename,
  toggleFavorite,
  crumbs,
  describeTransfer,
  filterItems,
  joinPath,
  kindOf,
  lastUndoableMove,
  opSummary,
  parentOf,
  sortItems,
  toggleIn,
  undoGroups,
  validName,
  wantsFilesScreen,
  type FileItem,
  type FileOp,
} from "../shared/files";

const f = (name: string, o: Partial<FileItem> = {}): FileItem => ({ path: `Download/${name}`, name, dir: false, size: 10, modified: 1000, ...o });

describe("file manager helpers", () => {
  it("puts folders first and sorts by the chosen key", () => {
    const items = [f("b.txt", { size: 5 }), f("a.txt", { size: 50 }), f("zdir", { dir: true }), f("c.pdf", { size: 20 })];
    expect(sortItems(items, "name").map((i) => i.name)).toEqual(["zdir", "a.txt", "b.txt", "c.pdf"]);
    expect(sortItems(items, "size", true).map((i) => i.name)).toEqual(["zdir", "a.txt", "c.pdf", "b.txt"]);
    expect(sortItems(items, "type").map((i) => i.name)).toEqual(["zdir", "c.pdf", "a.txt", "b.txt"]);
    expect(sortItems([f("file10.txt"), f("file2.txt")], "name").map((i) => i.name)).toEqual(["file2.txt", "file10.txt"]);
  });
  it("filters by name and finds kinds", () => {
    expect(filterItems([f("Report.PDF"), f("x.txt")], "report").length).toBe(1);
    expect(filterItems([f("a")], "  ").length).toBe(1);
    expect(kindOf(f("a.JPG"))).toBe("image");
    expect(kindOf(f("a.docx"))).toBe("doc");
    expect(kindOf(f("a", { dir: true }))).toBe("folder");
    expect(kindOf(f(".hidden"))).toBe("other");
  });
  it("builds paths and breadcrumbs", () => {
    expect(parentOf("a/b/c.txt")).toBe("a/b");
    expect(parentOf("c.txt")).toBe("");
    expect(joinPath("", "x")).toBe("x");
    expect(joinPath("a/", "x")).toBe("a/x");
    expect(crumbs("a/b").map((c) => c.label)).toEqual(["Phone", "a", "b"]);
    expect(crumbs("a/b")[2].path).toBe("a/b");
  });
  it("toggles selection and checks names", () => {
    expect(toggleIn(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleIn(["a", "b"], "a")).toEqual(["b"]);
    expect(validName("New folder")).toBe(true);
    expect(validName("a/b")).toBe(false);
    expect(validName(".hidden")).toBe(false);
    expect(validName("  ")).toBe(false);
  });
  it("recognises the voice phrase", () => {
    expect(wantsFilesScreen("open my files")).toBe(true);
    expect(wantsFilesScreen("Open the file manager.")).toBe(true);
    expect(wantsFilesScreen("open files please")).toBe(true);
    expect(wantsFilesScreen("open my files and move the pdfs to documents")).toBe(false);
    expect(wantsFilesScreen("move my files")).toBe(false);
  });
});

describe("copy and move log", () => {
  let n = 0;
  const id = () => `id${n++}`;
  const mv = (pairs: [string, string][]): Omit<FileOp, "id"> => ({ at: 1, kind: "move", pairs });
  it("keeps the newest first and never drops entries", () => {
    let log: FileOp[] = [];
    for (let i = 0; i < 10_050; i++) log = addOp(log, mv([[`a${i}`, `b/a${i}`]]), id);
    expect(log.length).toBe(10_050);
    expect(log[0].pairs[0][0]).toBe("a10049");
  });
  it("describes operations", () => {
    expect(opSummary({ id: "x", at: 1, kind: "move", pairs: [["Download/a.pdf", "Documents/a.pdf"]] })).toBe("Moved a.pdf to Documents");
    expect(opSummary({ id: "x", at: 1, kind: "copy", pairs: [["a", "D/a"], ["b", "D/b"]] })).toBe("Copied 2 files to D");
  });
  it("finds the last move that can be undone and groups it by original folder", () => {
    const log: FileOp[] = [
      { id: "3", at: 3, kind: "copy", pairs: [["a", "b/a"]] },
      { id: "2", at: 2, kind: "move", undone: true, pairs: [["a", "b/a"]] },
      { id: "1", at: 1, kind: "move", pairs: [["Download/x.pdf", "Docs/x.pdf"], ["Download/y.pdf", "Docs/y.pdf"], ["DCIM/z.jpg", "Docs/z.jpg"]] },
    ];
    const op = lastUndoableMove(log)!;
    expect(op.id).toBe("1");
    expect(undoGroups(op)).toEqual([
      { folder: "Download", paths: ["Docs/x.pdf", "Docs/y.pdf"] },
      { folder: "DCIM", paths: ["Docs/z.jpg"] },
    ]);
    expect(lastUndoableMove([])).toBeUndefined();
  });
  it("words the result plainly", () => {
    expect(describeTransfer("move", 3, 0, "Docs")).toBe("Moved 3 files to Docs.");
    expect(describeTransfer("copy", 1, 2, "")).toBe("Copied 1 file to the top of the phone. 2 could not be copied.");
    expect(describeTransfer("move", 0, 0, "Docs")).toBe("Nothing matched, so nothing was done.");
  });
});

describe("zip, text, favorites", () => {
  it("knows zips and editable text", () => {
    expect(isZip("a.ZIP")).toBe(true);
    expect(isZip("a.rar")).toBe(false);
    expect(isEditable("notes.txt")).toBe(true);
    expect(isEditable("x.JSON")).toBe(true);
    expect(isEditable("pic.jpg")).toBe(false);
  });
  it("toggles favorites", () => {
    let l = toggleFavorite([], "Documents/Work");
    expect(l).toEqual([{ path: "Documents/Work", label: "Work" }]);
    expect(isFavorite(l, "Documents/Work")).toBe(true);
    l = toggleFavorite(l, "Documents/Work");
    expect(l.length).toBe(0);
    expect(toggleFavorite([], "")[0].label).toBe("Phone");
  });
  it("undoes each operation only once", () => {
    expect(canUndo({ id: "1", at: 1, kind: "rename", pairs: [["a", "b"]] })).toBe(true);
    expect(canUndo({ id: "1", at: 1, kind: "rename", undone: true, pairs: [["a", "b"]] })).toBe(false);
    expect(canUndo({ id: "1", at: 1, kind: "copy", pairs: [["a", "b"]] })).toBe(true);
  });
});

describe("batch rename", () => {
  const items = [
    { path: "P/IMG_1.jpg", name: "IMG_1.jpg", modified: Date.UTC(2026, 10, 3) },
    { path: "P/IMG_2.jpg", name: "IMG_2.jpg", modified: Date.UTC(2026, 10, 4) },
    { path: "P/IMG_3.png", name: "IMG_3.png", modified: Date.UTC(2026, 10, 5) },
  ];
  const o = { mode: "pattern" as const, pattern: "Holiday {n}", find: "", replace: "", start: 1, pad: 0 };
  it("numbers files and keeps extensions", () => {
    expect(planRename(items, o).map((s) => s.to)).toEqual(["Holiday 1.jpg", "Holiday 2.jpg", "Holiday 3.png"]);
    expect(planRename(items, { ...o, pattern: "{date}_{n}", pad: 3, start: 7 }).map((s) => s.to)).toEqual(["2026-11-03_007.jpg", "2026-11-04_008.jpg", "2026-11-05_009.png"]);
  });
  it("finds and replaces inside names", () => {
    const r = planRename(items, { ...o, mode: "replace", find: "IMG_", replace: "Pic-" });
    expect(r.map((s) => s.to)).toEqual(["Pic-1.jpg", "Pic-2.jpg", "Pic-3.png"]);
  });
  it("never overwrites: clashes get (1)", () => {
    const r = planRename(items, { ...o, pattern: "Same" }, ["Same.jpg", "other.txt"]);
    expect(r.map((s) => s.to)).toEqual(["Same (1).jpg", "Same (2).jpg", "Same.png"]);
  });
  it("lets names move around within the selection and skips no-ops", () => {
    const r = planRename([{ path: "P/a.txt", name: "a.txt" }, { path: "P/b.txt", name: "b.txt" }], { ...o, pattern: "{name}" }, ["a.txt", "b.txt"]);
    expect(r.every((s) => !s.ok)).toBe(true);
    const r2 = planRename([{ path: "P/a.txt", name: "a.txt" }], { ...o, pattern: "a" }, ["a.txt"]);
    expect(r2[0].ok).toBe(false);
  });
  it("rejects empty and hidden results and bad characters", () => {
    expect(planRename([{ path: "P/a.txt", name: "a.txt" }], { ...o, mode: "replace", find: "a", replace: "" })[0].ok).toBe(false);
    expect(planRename([{ path: "P/a.txt", name: "a.txt" }], { ...o, pattern: "x/y:z" })[0].to).toBe("x_y_z.txt");
  });
});
