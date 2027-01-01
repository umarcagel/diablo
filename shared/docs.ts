/** Which files open in Diablo's own document viewer, and small helpers for it. */
export type DocKind = "pdf" | "docx" | "xlsx" | "pptx";

export function docKind(name: string): DocKind | null {
  const e = name.toLowerCase().split(".").pop() ?? "";
  if (e === "doc" || e === "xls" || e === "ppt") return "docx"; // older files open as plain text in the same viewer
  return e === "pdf" || e === "docx" || e === "xlsx" || e === "pptx" ? e : null;
}

/** A name the reader can recognise: the file's own name when it ends in a known type, otherwise one made from its mime type. Null when Diablo cannot read it. */
export function viewableName(name: string, mime = ""): string | null {
  if (docKind(name)) return name;
  const m = mime.toLowerCase();
  const ext = m.includes("pdf") ? "pdf" : m.includes("wordprocessingml") ? "docx" : m.includes("spreadsheetml") ? "xlsx" : m.includes("presentationml") ? "pptx" : "";
  return ext ? `${name || "File"}.${ext}` : null;
}

export const FONT_STEPS = [13, 15, 17, 20, 24] as const;
export const PDF_ZOOMS = [1, 1.5, 2, 3] as const;

/** Next step up or down, staying inside the list. */
export function step<T extends number>(list: readonly T[], cur: T, dir: 1 | -1): T {
  const i = list.indexOf(cur);
  const at = i < 0 ? 0 : i;
  return list[Math.min(list.length - 1, Math.max(0, at + dir))];
}

/** Height of a page drawn at a given width, from the page size in points. */
export const pageHeight = (size: [number, number] | undefined, width: number): number => {
  const [w, h] = size && size[0] > 0 && size[1] > 0 ? size : [595, 842];
  return Math.round((width * h) / w);
};

/** Spreadsheet columns as letters: 0 → A, 26 → AA. */
export function colLetter(i: number): string {
  let n = Math.max(0, Math.floor(i)) + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Longest row, so every row of a sheet can be drawn with the same number of cells. */
export const widest = (rows: string[][]): number => rows.reduce((n, r) => Math.max(n, r.length), 0);

type TextDoc =
  | { kind: "docx"; blocks: { t: string; x?: string; rows?: string[][] }[] }
  | { kind: "xlsx"; sheets: { name: string; rows: string[][] }[] }
  | { kind: "pptx"; slides: { n: number; lines: string[] }[] };

/** The words of an opened Word, Excel or PowerPoint file as plain text, for reading aloud, notes and task finding. */
export function docText(doc: TextDoc, maxChars = 60000): string {
  const out: string[] = [];
  if (doc.kind === "docx") {
    for (const b of doc.blocks) {
      if (b.t === "tbl") for (const r of b.rows ?? []) out.push(r.filter((c) => c.trim()).join(", "));
      else if (b.x && b.x.trim()) out.push(b.t === "li" ? `- ${b.x.trim()}` : b.x.trim());
    }
  } else if (doc.kind === "xlsx") {
    for (const sh of doc.sheets) {
      out.push(sh.name);
      for (const r of sh.rows) {
        const line = r.filter((c) => c.trim()).join(", ");
        if (line) out.push(line);
      }
    }
  } else {
    for (const sl of doc.slides) {
      out.push(`Slide ${sl.n}`);
      for (const l of sl.lines) if (l.trim()) out.push(l.trim());
    }
  }
  return out.join("\n").slice(0, maxChars);
}
