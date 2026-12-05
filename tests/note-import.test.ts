import { describe, expect, it } from "vitest";
import { EnexStream, htmlToText, importFile, parseEnex } from "../shared/note-import";
import { dropHistory, MAX_VERSIONS, pushVersion, versionsOf } from "../shared/note-history";

const enexSample = `<?xml version="1.0"?><en-export><note><title>Shopping &amp; more</title><content><![CDATA[<?xml version="1.0"?><en-note><div>Buy:</div><div><en-todo checked="true"/>Milk</div><div><en-todo/>Eggs</div><ul><li>Bread</li></ul><div><b>Bold</b> and <a href="https://a.com">link</a></div><en-media hash="x"/></en-note>]]></content><created>20240102T030405Z</created><tag>home</tag><tag>food</tag></note><note><title>Two</title><content><![CDATA[<en-note>Hello</en-note>]]></content></note></en-export>`;

describe("importing notes", () => {
  it("streams a big Evernote file in small pieces and drops attachments", () => {
    const withRes = enexSample.replace("<created>20240102", "<resource><data>" + "QUJD".repeat(500) + "</data><resource-attributes><file-name>a.png</file-name></resource-attributes></resource><created>20240102");
    for (const size of [1, 7, 64, 100000]) {
      const st = new EnexStream();
      const got = [];
      for (let i = 0; i < withRes.length; i += size) got.push(...st.push(withRes.slice(i, i + size)));
      got.push(...st.end());
      expect(got).toHaveLength(2);
      expect(got[0].title).toBe("Shopping & more");
      expect(got[0].created).toBe("2024-01-02T03:04:05.000Z");
      expect(got[1].title).toBe("Two");
    }
  });
  it("can keep attachments with their own note, whatever the piece size", () => {
    const png = "QUJD".repeat(40);
    const xml = `<en-export><note><title>A</title><content><![CDATA[<en-note>x</en-note>]]></content><resource><data encoding="base64">${png}\n${png}</data><mime>image/png</mime><resource-attributes><file-name>pic.png</file-name></resource-attributes></resource><resource><data encoding="base64">QUJD</data><mime>application/pdf</mime></resource></note><note><title>B</title><content><![CDATA[<en-note>y</en-note>]]></content></note></en-export>`;
    for (const size of [3, 50, 100000]) {
      for (const mode of ["images", "all", "none"] as const) {
        const st = new EnexStream(mode);
        const got: ReturnType<EnexStream["end"]> = [];
        for (let i = 0; i < xml.length; i += size) got.push(...st.push(xml.slice(i, i + size)));
        got.push(...st.end());
        expect(got.map((n) => n.title)).toEqual(["A", "B"]);
        const files = got[0].files ?? [];
        expect(files.length).toBe(mode === "all" ? 2 : mode === "images" ? 1 : 0);
        if (files[0]) {
          expect(files[0].name).toBe("pic.png");
          expect(files[0].data).toBe(png + png);
        }
        if (mode === "all") expect(files[1].name).toBe("attachment-2.pdf");
        expect(got[1].files).toBeUndefined();
      }
    }
  });
  it("reads Evernote exports", () => {
    const n = parseEnex(enexSample);
    expect(n).toHaveLength(2);
    expect(n[0].title).toBe("Shopping & more");
    expect(n[0].tags).toEqual(["home", "food"]);
    expect(n[0].created).toBe("2024-01-02T03:04:05.000Z");
    expect(n[0].text).toContain("- [x] Milk");
    expect(n[0].text).toContain("- [ ] Eggs");
    expect(n[0].text).toContain("- Bread");
    expect(n[0].text).toContain("**Bold**");
    expect(n[0].text).toContain("[link](https://a.com)");
    expect(n[1].text).toBe("Hello");
  });
  it("reads html, markdown and text", () => {
    expect(htmlToText("<p>a&nbsp;b</p><p>c</p>")).toBe("a b\n\nc");
    const h = importFile("page.html", "<html><head><title>My page</title></head><body><h1>Head</h1><p>Body</p></body></html>")[0];
    expect(h.title).toBe("My page");
    expect(h.text).toContain("# Head");
    const md = importFile("x.md", "# Title here\n\nSome text")[0];
    expect(md.title).toBe("Title here");
    expect(md.text).toBe("Some text");
    expect(importFile("my_notes.txt", "just words")[0].title).toBe("my notes");
    expect(importFile("a.zip", "x")).toEqual([]);
    expect(importFile("empty.txt", "  ")).toEqual([]);
  });
});

describe("note history", () => {
  const t0 = new Date("2026-01-01T10:00:00Z");
  const min = (m: number) => new Date(t0.getTime() + m * 60000);
  it("keeps versions newest first and skips repeats", () => {
    let h = pushVersion({}, "n", { title: "A", text: "one" }, t0);
    h = pushVersion(h, "n", { title: "A", text: "one" }, min(1));
    expect(versionsOf(h, "n")).toHaveLength(1);
    h = pushVersion(h, "n", { title: "A", text: "two" }, min(10));
    expect(versionsOf(h, "n").map((v) => v.text)).toEqual(["two", "one"]);
  });
  it("one editing session is one version, and the list is capped", () => {
    let h = pushVersion({}, "n", { title: "A", text: "base" }, t0);
    h = pushVersion(h, "n", { title: "A", text: "e1" }, min(10));
    h = pushVersion(h, "n", { title: "A", text: "e2" }, min(12));
    expect(versionsOf(h, "n").map((v) => v.text)).toEqual(["e2", "base"]);
    for (let i = 0; i < 30; i++) h = pushVersion(h, "n", { title: "A", text: `v${i}` }, min(100 + i * 10));
    expect(versionsOf(h, "n")).toHaveLength(MAX_VERSIONS);
    expect(Object.keys(dropHistory(h, new Set()))).toEqual([]);
  });
});

import { combinedText, enex, markdownFiles } from "../shared/notes-export";
import { emptyState } from "../shared/notebooks";
import type { NoteItem } from "../shared/backup";

const nt = (id: string, title: string, text: string, extra: Partial<NoteItem> = {}): NoteItem => ({ id, title, text, createdAt: "2026-01-02T03:04:05.000Z", updatedAt: "2026-01-02T03:04:05.000Z", ...extra } as NoteItem);

describe("exporting notes", () => {
  const nb = emptyState();
  it("makes one markdown file per note with unique names", () => {
    const files = markdownFiles([nt("1", "Plan", "a ++u++"), nt("2", "Plan", "b"), nt("3", "Gone", "c", { deletedAt: "2026-01-01T00:00:00.000Z" })], nb);
    expect(files.map((f) => f.path)).toEqual(["My notes/Plan.md", "My notes/Plan (2).md"]);
    expect(files[0].text).toContain("<u>u</u>");
    expect(files[0].text).toContain('title: "Plan"');
  });
  it("evernote export reads back with our importer", () => {
    const x = enex([nt("1", "Shop & more", "- [x] Milk\n- [ ] Eggs\n# Head\nplain **bold**", { tags: ["home"] })], nb);
    const back = parseEnex(x);
    expect(back).toHaveLength(1);
    expect(back[0].title).toBe("Shop & more");
    expect(back[0].tags).toEqual(["home"]);
    expect(back[0].text).toContain("- [x] Milk");
    expect(back[0].text).toContain("- [ ] Eggs");
    expect(back[0].text).toContain("**bold**");
  });
  it("combined text lists every note", () => {
    const t = combinedText([nt("1", "A", "one"), nt("2", "B", "two")], nb);
    expect(t).toContain("==== My notes ====");
    expect(t).toContain("one");
    expect(t).toContain("two");
  });
});
