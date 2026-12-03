import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALLOWED_GAPS, ALLOWED_PADS, ALLOWED_RADII } from "../constants/layout";

const root = new URL("../", import.meta.url);
const files = [
  ...readdirSync(new URL("components/", root)).filter((f) => f.endsWith(".tsx")).map((f) => `components/${f}`),
  "app/(tabs)/index.tsx",
];
const used = (re: RegExp) => {
  const bad: string[] = [];
  for (const f of files) {
    for (const m of readFileSync(new URL(f, root), "utf8").matchAll(re)) bad.push(`${f} ${m[0]}`);
  }
  return bad;
};

describe("one rhythm", () => {
  it("screens only use the shared corner sizes", () => {
    const stray = used(/border[A-Za-z]*Radius: (\d+)/g).filter((x) => !ALLOWED_RADII.includes(Number(x.split(": ")[1])));
    expect(stray).toEqual([]);
  });
  it("screens only use the shared gaps", () => {
    const stray = used(/\bgap: (\d+)/g).filter((x) => !ALLOWED_GAPS.includes(Number(x.split(": ")[1])));
    expect(stray).toEqual([]);
  });
  it("screens only use the shared padding and margin sizes", () => {
    const stray = used(/\b(?:padding|margin)[A-Za-z]*: (-?\d+)\b/g).filter((x) => !ALLOWED_PADS.includes(Number(x.split(": ")[1])));
    expect(stray).toEqual([]);
  });
  it("full-screen pages share one panel style", () => {
    const own = used(/panel: \{ backgroundColor/g);
    // sheets (attach, share, effort) keep their own bottom-sheet look; every other panel uses SCREEN_PANEL
    expect(own.filter((x) => !/attach-sheet|share-panel|effort-sheet|files-panel|message-actions-sheet|ask-mode-sheet/.test(x))).toEqual([]);
  });
});
