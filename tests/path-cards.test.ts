import { describe, expect, it } from "vitest";
import { pathsIn } from "../shared/path-cards";

describe("path cards", () => {
  it("finds files, ignores folders and duplicates", () => {
    const t = "Found:\n1. /storage/emulated/0/Download/Invoice March.pdf (2 MB)\n2. `/storage/emulated/0/DCIM/a.jpg`.\nFolder: /storage/emulated/0/Download\nAgain /storage/emulated/0/DCIM/a.jpg";
    const r = pathsIn(t);
    expect(r.map((c) => c.path)).toEqual(["/storage/emulated/0/Download/Invoice March.pdf", "/storage/emulated/0/DCIM/a.jpg"]);
    expect(r[0].name).toBe("Invoice March.pdf");
    expect(r[0].folder).toBe("0/Download");
  });
  it("memory card paths work and plain text gives nothing", () => {
    expect(pathsIn("see /storage/1A2B-3C4D/Notes/todo.txt")).toHaveLength(1);
    expect(pathsIn("nothing here")).toEqual([]);
  });
  it("caps the number of cards", () => {
    const t = Array.from({ length: 20 }, (_, i) => `/sdcard/x/f${i}.txt`).join("\n");
    expect(pathsIn(t)).toHaveLength(6);
  });
});
