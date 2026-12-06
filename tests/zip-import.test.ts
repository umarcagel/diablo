import { describe, expect, it } from "vitest";
import { mimeFor, planZip } from "../shared/zip-import";

describe("zip import plan", () => {
  it("finds notes, notebooks and attachments", () => {
    const p = planZip(["Inkpad/Work/Plan.txt", "Inkpad/Work/Plan_files/a.png", "Inkpad/Home/List.md", "Inkpad/Home/pic.jpg", "Inkpad/.hidden", "__MACOSX/x.txt", "Inkpad/Work/"]);
    expect(p.notes.map((n) => [n.title, n.notebook])).toEqual([["Plan", "Work"], ["List", "Home"]]);
    expect(p.notes[0].attachments).toEqual(["Inkpad/Work/Plan_files/a.png"]);
    expect(p.strayFiles).toEqual(["Inkpad/Home/pic.jpg"]);
    expect(p.archiveOnly).toBe(false);
  });
  it("flat zips have no notebook", () => {
    const p = planZip(["a.txt", "b.html"]);
    expect(p.notes.map((n) => n.notebook)).toEqual([null, null]);
    expect(p.notes[1].kind).toBe("html");
  });
  it("spots a private backup", () => {
    expect(planZip(["backup.json", "data.db"]).archiveOnly).toBe(true);
  });
  it("guesses types", () => {
    expect(mimeFor("x.JPG")).toBe("image/jpeg");
    expect(mimeFor("x.zzz")).toBe("application/octet-stream");
  });
});
