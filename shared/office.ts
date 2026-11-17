/** Text out of Word (.docx) and Excel (.xlsx) files, from their XML parts. Pure and bounded. */
export const DOCX_PARTS = ["^word/document\\.xml$"];
export const XLSX_PARTS = ["^xl/workbook\\.xml$", "^xl/sharedStrings\\.xml$", "^xl/worksheets/sheet\\d+\\.xml$", "^xl/_rels/workbook\\.xml\\.rels$"];

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function unxml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}

/** Paragraphs of a Word document, one per line. */
export function docxText(xml: string): string {
  const marked = xml
    .replace(/<w:tab\s*\/>/g, "\u0003")
    .replace(/<w:(?:br|cr)\b[^>]*\/>/g, "\u0004")
    .replace(/<\/w:p>/g, "\u0004\u0004")
    .replace(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g, (_m, t: string) => `\u0001${t}\u0002`);
  let out = "";
  for (const m of marked.matchAll(/\u0001([\s\S]*?)\u0002|(\u0003)|(\u0004\u0004)|(\u0004)/g)) {
    if (m[1] !== undefined) out += unxml(m[1]);
    else if (m[2]) out += "\t";
    else if (m[3]) out += "\n";
    else out += "\n";
  }
  return out.split("\n").map((l) => l.trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function colIndex(ref: string): number {
  const m = /^([A-Z]+)/.exec(ref);
  if (!m) return 0;
  let n = 0;
  for (const c of m[1]) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

function sharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) =>
    unxml([...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")),
  );
}

export type SheetLimits = { maxRows: number; maxCols: number };
export const SHEET_LIMITS: SheetLimits = { maxRows: 2000, maxCols: 40 };

/** Each sheet as tab-separated rows under its name. */
export function xlsxText(entries: Record<string, string>, limits: SheetLimits = SHEET_LIMITS): string {
  const strings = sharedStrings(entries["xl/sharedStrings.xml"]);
  const names = [...(entries["xl/workbook.xml"] ?? "").matchAll(/<sheet\b[^>]*\bname="([^"]*)"[^>]*\br:id="([^"]*)"/g)].map((m) => ({ name: unxml(m[1]), rid: m[2] }));
  const rels = new Map<string, string>();
  for (const m of (entries["xl/_rels/workbook.xml.rels"] ?? "").matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]*)"/.exec(m[0])?.[1];
    const target = /\bTarget="([^"]*)"/.exec(m[0])?.[1];
    if (id && target) rels.set(id, target.replace(/^\/?(xl\/)?/, "xl/"));
  }
  const sheetKeys = Object.keys(entries).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.replace(/\D/g, ""), 10) - parseInt(b.replace(/\D/g, ""), 10));
  const parts: string[] = [];
  sheetKeys.slice(0, 30).forEach((key, i) => {
    const named = names.find((n) => rels.get(n.rid) === key);
    const title = named?.name ?? names[i]?.name ?? `Sheet ${i + 1}`;
    const rows: string[] = [];
    for (const rm of entries[key].matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      if (rows.length >= limits.maxRows) break;
      const cells: string[] = [];
      for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cm[1];
        const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1] ?? "";
        const col = ref ? colIndex(ref) : cells.length;
        if (col >= limits.maxCols) continue;
        const type = /\bt="([^"]*)"/.exec(attrs)?.[1];
        const inner = cm[2] ?? "";
        let value = "";
        if (type === "s") value = strings[parseInt(/<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "", 10)] ?? "";
        else if (type === "inlineStr") value = unxml([...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(""));
        else value = unxml(/<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "");
        while (cells.length < col) cells.push("");
        cells[col] = value.replace(/[\t\r\n]+/g, " ");
      }
      if (cells.some((c) => c !== "")) rows.push(cells.join("\t").trimEnd());
    }
    parts.push(`## ${title}\n${rows.join("\n")}`);
  });
  return parts.join("\n\n").trim();
}

export type OfficeKind = "docx" | "xlsx" | "unsupported-office";
export function officeKind(name: string, mime = ""): OfficeKind | null {
  const n = name.toLowerCase();
  if (n.endsWith(".docx") || mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "docx";
  if (n.endsWith(".xlsx") || mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") return "xlsx";
  if (/\.(doc|xls|ppt|pptx|odt|ods|odp|rtf)$/.test(n)) return "unsupported-office";
  return null;
}
