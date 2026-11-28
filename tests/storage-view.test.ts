import { describe, expect, it } from "vitest";

import { categoryLabel, fitSegments, overview, reclaimable, sumBytes, wipesAGroup } from "../shared/storage-view";

const f = (path: string, size: number, modified: number) => ({ path, name: path.split("/").pop()!, dir: false, size, modified });

describe("storage view", () => {
  it("builds the breakdown biggest first and shows what Diablo cannot see", () => {
    const o = overview({ image: { count: 10, bytes: 2000 }, video: { count: 2, bytes: 5000 }, other: { count: 0, bytes: 0 } }, 9000, 10000);
    expect(o.rows.map((r) => r.id)).toEqual(["video", "image"]);
    expect(o.seenBytes).toBe(7000);
    expect(o.unseenBytes).toBe(2000);
    expect(o.usedPct).toBe(90);
    expect(o.segments.length).toBe(3);
    expect(Math.abs(o.segments[0].frac - 0.5) < 0.001).toBe(true);
  });
  it("never shows a negative unseen share or more than full", () => {
    const o = overview({ video: { count: 1, bytes: 5000 } }, 3000, 4000);
    expect(o.unseenBytes).toBe(0);
    expect(o.segments.length).toBe(1);
    const fit = fitSegments([{ color: "a", frac: 0.8 }, { color: "b", frac: 0.8 }]);
    expect(Math.abs(fit[0].frac + fit[1].frac - 1) < 0.001).toBe(true);
    expect(overview({}, 0, 0).rows).toEqual([]);
  });
  it("keeps the oldest of each duplicate group and counts the saving", () => {
    const groups = [{ size: 100, files: [f("a/new.jpg", 100, 20), f("b/orig.jpg", 100, 10), f("c/x.jpg", 100, 30)] }];
    const r = reclaimable(groups);
    expect(r.extras.map((e) => e.path).sort()).toEqual(["a/new.jpg", "c/x.jpg"]);
    expect(r.bytes).toBe(200);
  });
  it("warns when a selection would delete every copy", () => {
    const groups = [{ size: 1, files: [f("a", 1, 1), f("b", 1, 2)] }];
    expect(wipesAGroup(groups, ["a"])).toBe(false);
    expect(wipesAGroup(groups, ["a", "b"])).toBe(true);
    expect(wipesAGroup(groups, [])).toBe(false);
  });
  it("labels and sums", () => {
    expect(categoryLabel("document")).toBe("Docs");
    expect(categoryLabel("nope")).toBe("Files");
    expect(sumBytes([{ size: 2 }, { size: 3 }])).toBe(5);
  });
});
