import { describe, expect, it } from "vitest";

import { apkStatus, apkTitle, isRedundant, mergeApkInfo } from "../shared/apk";
import { cleanupCards, totalSaving } from "../shared/cleanup";

const base = { path: "Download/a.apk", size: 10, modified: 1 };

describe("install files", () => {
  it("says whether an apk is still needed", () => {
    expect(apkStatus({ ...base, package: "x", code: 5 })).toBe("new");
    expect(apkStatus({ ...base, package: "x", code: 5, installedCode: 5 })).toBe("installed");
    expect(apkStatus({ ...base, package: "x", code: 6, installedCode: 5 })).toBe("update");
    expect(apkStatus({ ...base, package: "x", code: 4, installedCode: 5 })).toBe("older");
    expect(apkStatus({ ...base, broken: true })).toBe("broken");
    expect(apkStatus(base)).toBe("broken");
  });
  it("only calls installed, older and damaged files redundant", () => {
    expect(isRedundant({ ...base, package: "x", code: 5, installedCode: 5 })).toBe(true);
    expect(isRedundant({ ...base, package: "x", code: 4, installedCode: 5 })).toBe(true);
    expect(isRedundant({ ...base, broken: true })).toBe(true);
    expect(isRedundant({ ...base, package: "x", code: 6, installedCode: 5 })).toBe(false);
    expect(isRedundant({ ...base, package: "x", code: 6 })).toBe(false);
  });
  it("merges info and titles rows", () => {
    const rows = mergeApkInfo([base, { path: "b.apk", size: 1, modified: 1 }], [{ path: "Download/a.apk", label: "Diablo", package: "p", version: "1.2" }]);
    expect(apkTitle(rows[0])).toBe("Diablo 1.2");
    expect(apkTitle(rows[1])).toBe("b.apk");
  });
});

describe("free up space cards", () => {
  const input = {
    dupCount: 4, dupBytes: 70,
    oldVideos: { count: 2, bytes: 900 },
    oldScreenshots: { count: 0, bytes: 0 },
    oldDownloads: { count: 5, bytes: 300 },
    apks: { count: 1, bytes: 120 },
    junk: { count: 3, bytes: 10 },
    emptyFolders: 7,
  };
  it("lists only cards with something, biggest saving first, empty folders last", () => {
    const cards = cleanupCards(input);
    expect(cards.map((c) => c.id)).toEqual(["videos", "downloads", "apks", "duplicates", "junk", "empty"]);
    expect(totalSaving(cards)).toBe(1400);
  });
  it("shows nothing when the phone is tidy", () => {
    expect(cleanupCards({ ...input, dupCount: 0, oldVideos: { count: 0, bytes: 0 }, oldDownloads: { count: 0, bytes: 0 }, apks: { count: 0, bytes: 0 }, junk: { count: 0, bytes: 0 }, emptyFolders: 0 })).toEqual([]);
  });
});
