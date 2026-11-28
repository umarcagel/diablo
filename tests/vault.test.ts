import { describe, expect, it } from "vitest";
import { appTotal, passwordProblem, sortApps, takeOutSummary, vaultShownName, type AppSizeRow } from "../shared/vault";
import { isArchive } from "../shared/files";

const row = (package_: string, app: number, data: number, cache: number, system = false): AppSizeRow => ({ package: package_, label: package_, app, data, cache, system });

describe("vault and app sizes", () => {
  it("checks passwords", () => {
    expect(passwordProblem("abc")).toContain("at least 6");
    expect(passwordProblem("abcdef")).toBe("");
    expect(passwordProblem("abcdef", "abcdeg")).toContain("different");
    expect(passwordProblem("abcdef", "abcdef")).toBe("");
  });
  it("sorts biggest apps first and hides built-in ones by default", () => {
    const l = [row("a", 1, 1, 1), row("b", 10, 10, 10), row("sys", 100, 0, 0, true)];
    expect(sortApps(l, false).map((x) => x.package)).toEqual(["b", "a"]);
    expect(sortApps(l, true).map((x) => x.package)).toEqual(["sys", "b", "a"]);
    expect(appTotal(l[1])).toBe(30);
  });
  it("shows file names without folders and summarises", () => {
    expect(vaultShownName("Photos/2024/a.jpg")).toBe("a.jpg");
    expect(vaultShownName("a.jpg")).toBe("a.jpg");
    expect(takeOutSummary(1, 0)).toBe("1 file taken out of the vault.");
    expect(takeOutSummary(3, 2)).toBe("3 files taken out of the vault, 2 could not be.");
  });
  it("knows which archives open", () => {
    expect(isArchive("a.ZIP")).toBe(true);
    expect(isArchive("a.7z")).toBe(true);
    expect(isArchive("a.rar")).toBe(true);
    expect(isArchive("a.tar")).toBe(false);
  });
});
