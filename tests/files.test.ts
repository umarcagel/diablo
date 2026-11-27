import { describe, expect, it } from "vitest";

import {
  addOp,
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
  it("keeps the newest first and caps the log", () => {
    let log: FileOp[] = [];
    for (let i = 0; i < 130; i++) log = addOp(log, mv([[`a${i}`, `b/a${i}`]]), id);
    expect(log.length).toBe(100);
    expect(log[0].pairs[0][0]).toBe("a129");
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
