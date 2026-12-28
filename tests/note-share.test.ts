import { describe, expect, it } from "vitest";
import { shareBody, shareName } from "../shared/note-share";

describe("note share", () => {
  const a = { title: "Solar quote", text: "- item\nline", tags: ["work"] };
  const b = { title: "", text: "plain" };
  it("txt joins notes with titles", () => {
    const t = shareBody([a, b], "txt");
    expect(t).toContain("Solar quote   [work]");
    expect(t).toContain("Untitled");
    expect(t).toContain("plain");
  });
  it("md has headings", () => {
    expect(shareBody([a], "md").startsWith("# Solar quote")).toBe(true);
  });
  it("names the file", () => {
    expect(shareName([a], "txt", new Date("2026-12-28"))).toBe("Solar quote-2026-12-28.txt");
    expect(shareName([a, b], "md", new Date("2026-12-28"))).toBe("diablo-2-notes-2026-12-28.md");
  });
});
