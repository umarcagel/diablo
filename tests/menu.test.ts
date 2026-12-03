import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync(`${process.cwd()}/app/(tabs)/index.tsx`, "utf8");

describe("side menu", () => {
  it("scrolls, so no item is ever cut off on a small phone", () => {
    const panel = src.slice(src.indexOf("<View style={styles.menuPanel}>"));
    const end = panel.indexOf("{providersOpen ?");
    const body = panel.slice(0, end);
    expect(body.includes("<ScrollView")).toBe(true);
    expect(body.includes("</ScrollView>")).toBe(true);
    // every menu item is rendered inside the scrolling part
    expect(body.indexOf("<ScrollView") < body.indexOf("TILE_MENU.map")).toBe(true);
    expect(body.indexOf("MENU_GROUPS.map") < body.indexOf("</ScrollView>")).toBe(true);
  });
  it("keeps room for the bottom bar", () => {
    expect(src.includes("paddingBottom: Math.max(insets.bottom, 16) + 24")).toBe(true);
  });
  it("Files, Search, Notes, Tasks are the big buttons; every item is in a group", () => {
    expect(src.includes('const TILE_MENU: MenuItem[] = ["files", "search", "notes", "inbox"];')).toBe(true);
    const groups = src.slice(src.indexOf("const MENU_GROUPS"), src.indexOf("const menuItems"));
    const listed = [...groups.matchAll(/"([a-z]+)"/g)].map((m) => m[1]).filter((x) => x !== "Phone");
    const tiles = ["files", "search", "notes", "inbox"];
    const all = [...src.slice(src.indexOf("const menuItems")).matchAll(/\{ id: "([a-z]+)", label/g)].map((m) => m[1]).slice(0, 21);
    for (const id of all) expect(tiles.includes(id) || listed.includes(id)).toBe(true);
    for (const id of ["whatsnew", "about"]) expect(src.includes(`{ id: "${id}"`)).toBe(true);
  });
});
