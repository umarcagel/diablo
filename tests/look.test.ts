import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LOOK } from "../constants/look";

// The only colours screens may use. A new colour has to be added here on purpose, so the app keeps one look.
const ALLOWED = new Set(
  [...Object.values(LOOK).filter((v) => /^#/.test(v)), "#FFFFFF", "#000000", "#E6E1F0", "#FFF3E0", "#D98A0B", "#7A3E00", "#E9E7E1"].map((c) => c.toUpperCase()),
);
const root = new URL("../", import.meta.url);
const files = [
  ...readdirSync(new URL("components/", root)).filter((f) => f.endsWith(".tsx")).map((f) => `components/${f}`),
  "app/(tabs)/index.tsx",
];

describe("one look", () => {
  it("screens only use the shared colours", () => {
    const stray: string[] = [];
    for (const f of files) {
      for (const m of readFileSync(new URL(f, root), "utf8").matchAll(/#[0-9A-Fa-f]{6}\b/g)) {
        if (!ALLOWED.has(m[0].toUpperCase())) stray.push(`${f} ${m[0]}`);
      }
    }
    expect([...new Set(stray)]).toEqual([]);
  });
});
