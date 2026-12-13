import { describe, expect, it } from "vitest";
import { conflictText, jobSummary, percent, progressLine, type JobStatus } from "../shared/file-jobs";
import { addOp, canUndo, DEFAULT_SORT, opSummary, rememberSort, sortFor, SORT_MEMORY_MAX, undoAction, type FileOp } from "../shared/files";

const st = (o: Partial<JobStatus>): JobStatus => ({ state: "running", kind: "copy", total: 0, done: 0, files: 0, current: "", ...o });

describe("job progress", () => {
  it("computes a safe percentage", () => {
    expect(percent(st({ total: 200, done: 50 }))).toBe(25);
    expect(percent(st({ total: 0, done: 10 }))).toBe(0);
    expect(percent(st({ total: 100, done: 250 }))).toBe(100);
  });
  it("describes progress in words", () => {
    const t = progressLine(st({ kind: "move", total: 2048, done: 1024, current: "a.jpg" }));
    expect(t.startsWith("Moving · 50%")).toBe(true);
    expect(t.endsWith("a.jpg")).toBe(true);
    expect(progressLine(st({ kind: "zip" }))).toBe("Zipping");
  });
});

describe("name clashes", () => {
  it("asks about one or several names", () => {
    expect(conflictText(["a.txt"], "copy").title).toBe("That name is already there");
    const q = conflictText(["a", "b", "c", "d", "e"], "move");
    expect(q.title).toBe("5 names are already there");
    expect(q.message.includes("and 2 more")).toBe(true);
    expect(q.message.includes("recycle folder")).toBe(true);
  });
});

describe("what happened", () => {
  it("summarises honestly", () => {
    expect(jobSummary("copy", { done: [["a", "b/a"]], failed: [], skipped: 0 }, "b")).toBe("Copied 1 item to b.");
    expect(jobSummary("move", { done: [["a", "b/a"], ["c", "b/c"]], failed: [{ path: "d", why: "x" }], skipped: 1 }, "b")).toBe("Moved 2 items to b. 1 could not be moved; 1 skipped.");
    expect(jobSummary("copy", { done: [], cancelled: true }, "b")).toBe("Cancelled. Nothing was changed.");
    expect(jobSummary("copy", { done: [["a", "b/a"]], cancelled: true }, "b").startsWith("Cancelled. Copied 1 item")).toBe(true);
    expect(jobSummary("zip", { path: "Download/x.zip", files: 3 })).toBe("Made “x.zip” with 3 files.");
    expect(jobSummary("zip", { cancelled: true })).toBe("Cancelled. No zip was made.");
    expect(jobSummary("copy", { error: "It did not finish." })).toBe("It did not finish.");
    expect(jobSummary("copy", { done: [], failed: [], skipped: 0 }, "b")).toBe("Nothing matched, so nothing was done.");
  });
});

describe("undo for every kind", () => {
  const mk = (kind: FileOp["kind"]): FileOp => ({ id: "1", at: 0, kind, pairs: [["Download/a.txt", "Docs/a.txt"]] });
  it("chooses the right action", () => {
    expect(undoAction(mk("move"))).toBe("move-back");
    expect(undoAction(mk("rename"))).toBe("rename-back");
    expect(undoAction(mk("trash"))).toBe("restore");
    for (const k of ["copy", "zip", "unzip"] as const) expect(undoAction(mk(k))).toBe("trash-created");
  });
  it("allows undo only once and when there is something to undo", () => {
    expect(canUndo(mk("copy"))).toBe(true);
    expect(canUndo({ ...mk("copy"), undone: true })).toBe(false);
    expect(canUndo({ ...mk("trash"), pairs: [] })).toBe(false);
  });
  it("names them", () => {
    expect(opSummary(mk("trash"))).toBe("Deleted a.txt");
    expect(opSummary({ ...mk("zip"), pairs: [["x", "Download/x.zip"]] })).toBe("Zipped into x.zip");
    expect(opSummary({ ...mk("unzip"), pairs: [["Download/x.zip", "Download/x"]] })).toBe("Unzipped x.zip");
    expect(addOp([], { at: 1, kind: "trash", pairs: [["a", "r"]] }, () => "id")[0].kind).toBe("trash");
  });
});

describe("sort is remembered per folder", () => {
  it("falls back to the top folder, then to name", () => {
    expect(sortFor({}, "Download")).toEqual(DEFAULT_SORT);
    let m = rememberSort({}, "", "date", true);
    expect(sortFor(m, "Anything")).toEqual({ key: "date", desc: true });
    m = rememberSort(m, "Download", "size", true);
    expect(sortFor(m, "Download")).toEqual({ key: "size", desc: true });
    expect(sortFor(m, "Pictures")).toEqual({ key: "date", desc: true });
  });
  it("keeps the list bounded", () => {
    let m = {};
    for (let i = 0; i < SORT_MEMORY_MAX + 30; i++) m = rememberSort(m, `f${i}`, "name", false);
    expect(Object.keys(m).length).toBe(SORT_MEMORY_MAX);
    expect(sortFor(m, "f0")).toEqual(DEFAULT_SORT);
    expect(sortFor(m, `f${SORT_MEMORY_MAX + 29}`).key).toBe("name");
  });
});
