import { describe, expect, it } from "vitest";
import { isStorageQuestion, mb, storageReport } from "../shared/storage-health";

const z = { files: 0, bytes: 0 };
describe("storage health", () => {
  it("recognises the question", () => {
    expect(isStorageQuestion("storage health")).toBe(true);
    expect(isStorageQuestion("how much space does Diablo use for my notes")).toBe(true);
    expect(isStorageQuestion("play some music")).toBe(false);
  });
  it("formats sizes", () => {
    expect(mb(500)).toBe("1 KB");
    expect(mb(5 * 1048576)).toBe("5.0 MB");
    expect(mb(3 * 1073741824)).toBe("3.0 GB");
  });
  it("reports and warns", () => {
    const ok = storageReport({ notes: { files: 3, bytes: 3000000 }, history: z, memories: z, tasks: z, databaseBytes: 1048576, backups: z, freeBytes: 9e9 });
    expect(ok).toContain("Notes: 2.9 MB in 3 files");
    expect(ok).toContain("healthy");
    const low = storageReport({ notes: z, history: z, memories: z, tasks: z, databaseBytes: 0, backups: { files: 40, bytes: 2e9 }, freeBytes: 5e8 });
    expect(low).toContain("only 476.8 MB free");
    expect(low).toContain("clean up my backups");
  });
});
