import { describe, expect, it } from "vitest";
import { actionsFor, classify, linkIn, noteFromShare, parseShare, picksDeviceFirst, shareSummary, shareTitle, taskTitleFromShare } from "../shared/share";

const file = (name: string, mime: string) => ({ path: `file:///c/${name}`, name, mime, size: 10 });
const mk = (o: Partial<{ text: string; subject: string; files: ReturnType<typeof file>[] }>) => ({ text: "", subject: "", files: [], ...o });

describe("parsing", () => {
  it("accepts good shares and rejects junk or unsafe paths", () => {
    expect(parseShare("{}")).toBe(null);
    expect(parseShare("nope")).toBe(null);
    expect(parseShare('{"text":"hello","files":[]}')?.text).toBe("hello");
    const p = parseShare('{"text":"","files":[{"path":"file:///c/a.jpg","name":"a.jpg","mime":"image/jpeg","size":5},{"path":"/etc/passwd","name":"x"},{"path":"content://x/y","name":"z"}]}');
    // Big files from other apps arrive as content:// addresses and are kept; plain paths are still refused.
    expect(p?.files.map((f) => f.name)).toEqual(["a.jpg", "z"]);
  });
});

describe("share to a device", () => {
  const big = { path: "content://x/video", name: "trip.mp4", mime: "video/mp4", size: 1.5 * 1073741824 };
  it("goes straight to the device list for files, with no size or count limit", () => {
    expect(picksDeviceFirst(mk({ files: [big] }), 1)).toBe(true);
    expect(picksDeviceFirst(mk({ files: Array.from({ length: 500 }, (_, i) => file(`f${i}.bin`, "application/octet-stream")) }), 2)).toBe(true);
  });
  it("keeps the usual menu for text and links, or when nothing is connected", () => {
    expect(picksDeviceFirst(mk({ text: "https://example.com" }), 2)).toBe(false);
    expect(picksDeviceFirst(mk({ files: [big] }), 0)).toBe(false);
  });
  it("summarises what is being sent", () => {
    expect(shareSummary(mk({ files: [big] }))).toBe("trip.mp4 · 1.5 GB");
    expect(shareSummary(mk({ files: [file("a.pdf", "application/pdf"), file("b.pdf", "application/pdf")] }))).toBe("2 files · 20 B");
    expect(shareSummary(mk({ text: "https://example.com" }))).toBe("A link");
    expect(shareSummary(mk({ text: "hello" }))).toBe("Some text");
  });
});

describe("classifying and choices", () => {
  it("links, text, pictures, pdfs", () => {
    expect(classify(mk({ text: "https://example.com/story" }))).toBe("link");
    expect(classify(mk({ text: "Look at this https://example.com/story it's great" }))).toBe("link");
    expect(classify(mk({ text: "Meet Ada at 5. " + "word ".repeat(100) + "https://x.com" }))).toBe("text");
    expect(classify(mk({ files: [file("a.jpg", "image/jpeg"), file("b.png", "image/png")] }))).toBe("images");
    expect(classify(mk({ files: [file("a.pdf", "application/pdf")] }))).toBe("pdf");
    expect(classify(mk({ files: [file("a.pdf", "application/pdf"), file("b.jpg", "image/jpeg")] }))).toBe("mixed");
    expect(classify(mk({ files: [file("a.zip", "application/zip")] }))).toBe("other");
  });
  it("offers sensible actions and never an automatic one", () => {
    const imgs = mk({ files: [file("a.jpg", "image/jpeg"), file("b.jpg", "image/jpeg")] });
    expect(actionsFor("images", imgs).map((a) => a.action)).toEqual(["pdf-maker", "attach", "note"]);
    expect(actionsFor("images", imgs)[0].label).toBe("Make one PDF from 2 pictures");
    expect(actionsFor("link", mk({ text: "https://a.com" })).map((a) => a.action)).toContain("read");
    expect(actionsFor("other", mk({})).length).toBe(0);
    expect(shareTitle("images", imgs)).toBe("2 pictures were shared");
  });
  it("finds links", () => {
    expect(linkIn("see https://a.com/x).")).toBe("https://a.com/x");
    expect(linkIn("no link here")).toBe(null);
  });
});

describe("notes and tasks from shares", () => {
  it("uses subject or first line, bounded", () => {
    expect(noteFromShare(mk({ subject: "Recipe", text: "Mix flour" })).title).toBe("Recipe");
    expect(noteFromShare(mk({ text: "First line\nsecond" })).title).toBe("First line");
    expect(taskTitleFromShare(mk({ text: "x".repeat(500) })).length).toBe(200);
  });
});
