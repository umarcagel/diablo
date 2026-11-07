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
    expect(body.indexOf("<ScrollView") < body.indexOf("menuItems.filter((i) => PRIMARY_MENU")).toBe(true);
    expect(body.indexOf("menuItems.filter((i) => !PRIMARY_MENU") < body.indexOf("</ScrollView>")).toBe(true);
  });
  it("keeps room for the bottom bar", () => {
    expect(src.includes("paddingBottom: Math.max(insets.bottom, 16) + 24")).toBe(true);
  });
  it("main buttons are Workspace, Browser, Alarms, AI providers; About is still a menu item", () => {
    expect(src.includes('const PRIMARY_MENU: MenuItem[] = ["workspace", "browser", "alarms", "model"];')).toBe(true);
    for (const id of ["whatsnew", "guide", "about"]) expect(src.includes(`{ id: "${id}"`)).toBe(true);
  });
});
