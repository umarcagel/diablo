import { describe, expect, it } from "vitest";
import { isFavorite, MAX_RECENT_PLACES, pushRecent, toggleFavorite } from "../shared/files";

describe("pinned and recent", () => {
  it("pins folders and files and unpins them", () => {
    let l = toggleFavorite([], "Download");
    l = toggleFavorite(l, "Documents/cv.pdf", false);
    expect(l).toEqual([{ path: "Download", label: "Download" }, { path: "Documents/cv.pdf", label: "cv.pdf", dir: false }]);
    expect(isFavorite(l, "Documents/cv.pdf")).toBe(true);
    expect(toggleFavorite(l, "Download").length).toBe(1);
  });
  it("keeps the newest places first, once each, and bounded", () => {
    let r = pushRecent([], "A");
    r = pushRecent(r, "B");
    r = pushRecent(r, "A");
    expect(r.map((x) => x.path)).toEqual(["A", "B"]);
    expect(pushRecent(r, "")).toBe(r);
    for (let i = 0; i < 20; i++) r = pushRecent(r, `F${i}`);
    expect(r.length).toBe(MAX_RECENT_PLACES);
    expect(r[0].path).toBe("F19");
  });
});
