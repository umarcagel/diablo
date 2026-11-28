/** Which files open in Diablo's own document viewer, and small helpers for it. */
export type DocKind = "pdf" | "docx" | "xlsx" | "pptx";

export function docKind(name: string): DocKind | null {
  const e = name.toLowerCase().split(".").pop() ?? "";
  return e === "pdf" || e === "docx" || e === "xlsx" || e === "pptx" ? e : null;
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
