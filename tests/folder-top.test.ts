import { describe, expect, it } from "vitest";
import { hiddenLast, isDotName, topFolders } from "../shared/folder-top";

const d = (name: string, count = 1) => ({ path: name, name, dir: true, count });
describe("folder top", () => {
  it("never puts a dot folder or Android among the top four", () => {
    const t = topFolders([d(".thumbnails", 999), d("Android", 500), d("Zed", 5), d("Download", 2), d("DCIM", 3), d("Documents", 1), d("Pictures", 1)], []);
    expect(t.map((x) => x.label)).toEqual(["Download", "DCIM", "Documents", "Pictures"]);
  });
  it("pinned folders come first and are not repeated", () => {
    const t = topFolders([d("Download"), d("DCIM"), d("Zed", 50)], [{ path: "Zed", label: "Zed" }, { path: "Download", label: "Download" }]);
    expect(t.map((x) => x.label)).toEqual(["Zed", "Download", "DCIM"]);
    expect(topFolders([d("A")], [{ path: ".secret", label: ".secret" }]).map((x) => x.label)).toEqual(["A"]);
  });
  it("fills with the fullest folders when no usual ones exist", () => {
    expect(topFolders([d("a", 1), d("b", 9), d("c", 5)], [], 2).map((x) => x.label)).toEqual(["b", "c"]);
  });
  it("moves hidden names to the end, keeping order", () => {
    const l = hiddenLast([{ name: ".a" }, { name: "b" }, { name: ".c" }, { name: "d" }]);
    expect(l.map((x) => x.name)).toEqual(["b", "d", ".a", ".c"]);
    expect(isDotName(".x")).toBe(true);
    expect(isDotName("x.")).toBe(false);
  });
});
