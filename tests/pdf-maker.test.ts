import { describe, expect, it } from "vitest";
import { addPictures, MAX_PICTURES, movePicture, pdfName, progressText, removePicture, resultText, wantsPdfMaker, type Picture } from "../shared/pdf-maker";
import { TOOLS } from "../shared/agent-tools";
import { allowedToolsFor } from "../shared/skills";

const pic = (n: number): Picture => ({ uri: `file:///c/${n}.jpg`, name: `${n}.jpg` });
const many = (n: number) => Array.from({ length: n }, (_, i) => pic(i));

describe("picture list", () => {
  it("adds in order, skips repeats and stops at the limit", () => {
    const a = addPictures([], many(5));
    expect(a.list.length).toBe(5);
    const b = addPictures(a.list, [pic(2), pic(99)]);
    expect(b.list.length).toBe(6);
    expect(b.list[5].name).toBe("99.jpg");
    const c = addPictures(many(MAX_PICTURES - 1), [pic(90000), pic(90001), pic(90002)]);
    expect(c.list.length).toBe(MAX_PICTURES);
    expect(c.left).toBe(2);
  });
  it("moves and removes", () => {
    const l = many(4);
    expect(movePicture(l, 0, 1).map((p) => p.name)).toEqual(["1.jpg", "0.jpg", "2.jpg", "3.jpg"]);
    expect(movePicture(l, 3, 99).length).toBe(4);
    expect(movePicture(l, 0, -5)).toEqual(l);
    expect(movePicture(l, 9, 0)).toEqual(l);
    expect(removePicture(l, 1).map((p) => p.name)).toEqual(["0.jpg", "2.jpg", "3.jpg"]);
  });
  it("200 pictures fit", () => {
    expect(addPictures([], many(200)).list.length).toBe(200);
  });
});

describe("names and text", () => {
  it("makes safe file names", () => {
    expect(pdfName("My: scans/2026?.pdf")).toBe("My scans 2026");
    expect(pdfName("   ", new Date(2026, 10, 17, 9, 5))).toBe("Pictures 2026-11-17 0905");
    expect(pdfName("x".repeat(200)).length).toBe(60);
  });
  it("describes progress and results", () => {
    expect(progressText(34, 120)).toBe("Making your PDF… 34 of 120");
    expect(resultText({ pages: 1, skipped: 0, path: "Download/Diablo PDFs/a.pdf" })).toBe("Your PDF is ready: 1 page, saved in Download/Diablo PDFs/a.pdf.");
    expect(resultText({ pages: 8, skipped: 2, path: "p" }).includes("2 pictures couldn't be read and were left out")).toBe(true);
  });
});

describe("opening the maker by voice", () => {
  it("catches general requests only", () => {
    expect(wantsPdfMaker("make a PDF from pictures")).toBe(true);
    expect(wantsPdfMaker("Convert my photos to PDF")).toBe(true);
    expect(wantsPdfMaker("turn these screenshots into a pdf")).toBe(true);
    expect(wantsPdfMaker("make a pdf from my last 20 pictures")).toBe(false);
    expect(wantsPdfMaker("what is a pdf")).toBe(false);
    expect(wantsPdfMaker("read this pdf aloud")).toBe(false);
  });
});

describe("tools", () => {
  it("lets the assistant open the screen and use up to 200 newest pictures", () => {
    expect(TOOLS.find((t) => t.name === "open_pdf_maker")!.confirm).toBe("none");
    expect(allowedToolsFor(["pdf"])).toContain("open_pdf_maker");
    expect(JSON.stringify(TOOLS.find((t) => t.name === "images_to_pdf")!.params).includes('"max":200')).toBe(true);
  });
});
