import { describe, expect, it } from "vitest";
import { backupSummary, totalAppBytes, visibleApps, type AppRow } from "../shared/app-backup";

const apps: AppRow[] = [
  { package: "com.b", label: "Bravo", version: "1", bytes: 100, parts: 1, system: false },
  { package: "com.a", label: "alpha", version: "2", bytes: 300, parts: 3, system: false },
  { package: "com.sys", label: "Clock", version: "9", bytes: 50, parts: 1, system: true },
];

describe("app backup list", () => {
  it("hides built-in apps and sorts by name ignoring case", () => {
    expect(visibleApps(apps, false).map((a) => a.package)).toEqual(["com.a", "com.b"]);
    expect(visibleApps(apps, true).length).toBe(3);
  });
  it("filters by name or package", () => {
    expect(visibleApps(apps, true, "clo").map((a) => a.package)).toEqual(["com.sys"]);
    expect(visibleApps(apps, false, "com.b").length).toBe(1);
  });
  it("adds up the chosen sizes", () => {
    expect(totalAppBytes(apps, ["com.a", "com.b"])).toBe(400);
    expect(totalAppBytes(apps, [])).toBe(0);
  });
  it("summarises the result", () => {
    expect(backupSummary(1, 0, 0)).toBe("1 app saved.");
    expect(backupSummary(3, 1, 1)).toContain("1 could not be copied");
    expect(backupSummary(3, 0, 2)).toContain("2 of them are made of several parts");
  });
});
