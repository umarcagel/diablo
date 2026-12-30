import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RELEASES } from "../shared/whats-new";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("the version is the same everywhere", () => {
  const cfg = read("app.config.ts");
  const shown = /\n\s*version:\s*"([^"]+)"/.exec(cfg)?.[1];
  const pkg = JSON.parse(read("package.json")).version as string;
  it("the version the About page shows matches package.json and the newest release note", () => {
    expect(shown).toBe(pkg);
    expect(shown).toBe(RELEASES[0].version);
  });
  it("the version code is a whole number above 4800", () => {
    const code = Number(/versionCode:\s*(\d+)/.exec(cfg)?.[1]);
    expect(Number.isInteger(code) && code > 4800).toBe(true);
  });
});
