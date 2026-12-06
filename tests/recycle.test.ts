import { describe, expect, it } from "vitest";
import { recycleFolder, recycleTitle, recycleWhen } from "../shared/recycle";

describe("recycle names", () => {
  it("strips the time stamp", () => {
    expect(recycleTitle("20261206-063012_Invoice 3.pdf")).toBe("Invoice 3.pdf");
    expect(recycleTitle("plain.txt")).toBe("plain.txt");
  });
  it("says when and how long is left", () => {
    const now = Date.UTC(2026, 11, 6);
    expect(recycleWhen(now, now)).toBe("Deleted today · 30 days left");
    expect(recycleWhen(now - 86_400_000 * 3, now)).toBe("Deleted 3 days ago · 27 days left");
    expect(recycleWhen(now - 86_400_000 * 40, now)).toContain("0 days left");
  });
  it("finds the folder", () => {
    expect(recycleFolder("Download/Reports/a.pdf")).toBe("Download/Reports");
    expect(recycleFolder(undefined)).toBe("");
  });
});
