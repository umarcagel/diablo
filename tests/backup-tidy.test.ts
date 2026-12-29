import { describe, expect, it } from "vitest";
import { askDue, isNo, isTidyRequest, isYes, tidyPlan, tidyQuestion } from "../shared/backup-tidy";

const f = (n: string, size = 1048576) => ({ name: `Diablo memory backup ${n}.dmem`, size });

describe("backup tidy", () => {
  it("keeps the newest three, by date then time, and ignores other files", () => {
    const p = tidyPlan([f("2026-12-25"), f("2026-12-27 0800"), f("2026-12-27 2000"), f("2026-12-28 0100"), f("2026-12-26"), { name: "notes.pdf", size: 5 }]);
    expect(p.all).toBe(5);
    expect(p.old.map((x) => x.name)).toEqual([f("2026-12-26").name, f("2026-12-25").name]);
    expect(p.bytes).toBe(2 * 1048576);
  });
  it("asks only every seven days", () => {
    expect(askDue(8 * 86400000, 0)).toBe(true);
    expect(askDue(3 * 86400000, 86400000)).toBe(false);
  });
  it("understands requests and answers", () => {
    expect(isTidyRequest("clean up my backups")).toBe(true);
    expect(isTidyRequest("delete the old backups")).toBe(true);
    expect(isTidyRequest("make a backup")).toBe(false);
    expect(isYes("Yes please")).toBe(true);
    expect(isNo("no, keep them")).toBe(true);
    expect(isYes("not now")).toBe(false);
  });
  it("words the question with counts", () => {
    expect(tidyQuestion({ all: 24, old: [], bytes: 270 * 1048576 })).toContain("24 Diablo backups");
  });
});
