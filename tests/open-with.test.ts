import { describe, expect, it } from "vitest";
import { parseShare, routeOpened } from "../shared/share";

const f = (name: string, mime = "") => ({ path: "content://x/1", name, mime, size: 1 });
describe("Open with Diablo", () => {
  it("pictures and videos open in the viewer", () => {
    expect(routeOpened(f("a.jpg", "image/jpeg"))).toBe("viewer");
    expect(routeOpened(f("clip.MP4", "application/octet-stream"))).toBe("viewer");
    expect(routeOpened(f("x", "video/webm"))).toBe("viewer");
  });
  it("music opens in the player", () => {
    expect(routeOpened(f("a.pdf", "application/pdf"))).toBe("doc");
    expect(routeOpened(f("r.DOCX"))).toBe("doc");
    expect(routeOpened(f("song.mp3", "audio/mpeg"))).toBe("music");
    expect(routeOpened(f("voice.AMR"))).toBe("music");
  });
  it("note files and zips start an import, even with a vague type", () => {
    expect(routeOpened(f("Evernote.enex", "application/octet-stream"))).toBe("notes");
    expect(routeOpened(f("a.md", "text/markdown"))).toBe("notes");
    expect(routeOpened(f("notes.zip", "application/zip"))).toBe("notes");
  });
  it("everything else shows the usual choices", () => {
    expect(routeOpened(f("report.pdf", "application/pdf"))).toBe("doc");
    expect(routeOpened(f("data.bin"))).toBe("share");
  });
  it("the view flag survives reading what the phone handed over", () => {
    const p = parseShare(JSON.stringify({ text: "", subject: "", files: [{ path: "file:///a.jpg", name: "a.jpg", mime: "image/jpeg", size: 3 }], view: true }));
    expect(p?.view).toBe(true);
    const q = parseShare(JSON.stringify({ text: "hi", files: [] }));
    expect(q?.view).toBeUndefined();
  });
});
