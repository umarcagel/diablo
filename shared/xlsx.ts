/**
 * Excel (.xlsx) writer without any library: a zip of small XML files.
 * Text is stored as plain strings (never as formulas), so text from websites can never run as a formula;
 * the only formulas are our own HYPERLINK cells, and only for http(s) addresses.
 */
import { makeZip, utf8 } from "./zip";

export type XCell = string | number | null | { text: string; url: string };
export type XColumn = { title: string; kind?: "text" | "money" | "number"; currency?: string | null; width?: number };
export type XSheet = { name: string; columns: XColumn[]; rows: XCell[][] };

const esc = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** A..Z, AA..AZ ... for column numbers starting at 0. */
export function colName(n: number): string {
  let s = "";
  for (let x = n + 1; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

/** Excel sheet names: at most 31 characters, none of []:*?/\ , not empty, and unique. */
export function sheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw, i) => {
    let base = raw.replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || `Sheet ${i + 1}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 31 - String(n).length - 1)} ${n}`;
    used.add(name.toLowerCase());
    return name;
  });
}

const CURRENCY_FORMAT: Record<string, string> = { NGN: "₦", USD: "$", GBP: "£", EUR: "€" };
const moneyFormat = (currency: string | null | undefined) => {
  const sym = currency ? CURRENCY_FORMAT[currency] : undefined;
  return sym ? `"${sym}"#,##0.00` : "#,##0.00";
};

const safeUrl = (u: string) => /^https?:\/\//i.test(u) && u.length <= 250 && !/["\u0000-\u001f]/.test(u);

export function buildXlsx(sheetsIn: XSheet[], when: Date = new Date()): Uint8Array {
  const sheets = sheetsIn.length ? sheetsIn : [{ name: "Sheet 1", columns: [{ title: "Empty" }], rows: [] }];
  const names = sheetNames(sheets.map((s) => s.name));

  // Styles: 0 plain, 1 header, 2 number, 3 link, 4 wrapped text, then one money style per format.
  const formats: string[] = [];
  const moneyStyle = (currency: string | null | undefined) => {
    const f = moneyFormat(currency);
    let i = formats.indexOf(f);
    if (i < 0) {
      formats.push(f);
      i = formats.length - 1;
    }
    return 5 + i;
  };
  const sheetXml = sheets.map((sheet) => {
    const cols = sheet.columns;
    const widths = cols.map((c, ci) => {
      if (c.width) return c.width;
      let max = c.title.length;
      for (const r of sheet.rows.slice(0, 200)) {
        const v = r[ci];
        const len = v == null ? 0 : typeof v === "object" ? v.text.length : String(v).length;
        if (len > max) max = len;
      }
      return Math.min(60, Math.max(8, Math.round(max * 1.1) + 2));
    });
    const out: string[] = [];
    out.push(`<row r="1" ht="22" customHeight="1">${cols.map((c, ci) => `<c r="${colName(ci)}1" s="1" t="inlineStr"><is><t xml:space="preserve">${esc(c.title)}</t></is></c>`).join("")}</row>`);
    sheet.rows.forEach((row, ri) => {
      const r = ri + 2;
      const cells = cols.map((c, ci) => {
        const v = row[ci];
        const ref = `${colName(ci)}${r}`;
        if (v == null || v === "") return "";
        if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}" s="${c.kind === "money" ? moneyStyle(c.currency) : 2}"><v>${v}</v></c>`;
        if (typeof v === "object") {
          const label = esc(v.text.slice(0, 120));
          if (!safeUrl(v.url)) return `<c r="${ref}" s="4" t="inlineStr"><is><t xml:space="preserve">${esc(v.url.slice(0, 300))}</t></is></c>`;
          return `<c r="${ref}" s="3" t="str"><f>HYPERLINK("${esc(v.url)}","${label.replace(/&quot;/g, "&quot;&quot;")}")</f><v>${label}</v></c>`;
        }
        return `<c r="${ref}" s="4" t="inlineStr"><is><t xml:space="preserve">${esc(String(v).slice(0, 2000))}</t></is></c>`;
      });
      out.push(`<row r="${r}">${cells.join("")}</row>`);
    });
    const last = `${colName(Math.max(0, cols.length - 1))}${Math.max(1, sheet.rows.length + 1)}`;
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
      `<sheetFormatPr defaultRowHeight="15"/>` +
      `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` +
      `<sheetData>${out.join("")}</sheetData>` +
      (sheet.rows.length ? `<autoFilter ref="A1:${last}"/>` : "") +
      `</worksheet>`
    );
  });

  const numFmts = formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join("");
  const styles =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    (formats.length ? `<numFmts count="${formats.length}">${numFmts}</numFmts>` : "") +
    `<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font></fonts>` +
    `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFA31621"/><bgColor indexed="64"/></patternFill></fill></fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="${5 + formats.length}">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>` +
    `<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
    `<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>` +
    formats.map((_, i) => `<xf numFmtId="${164 + i}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join("") +
    `</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

  const files = [
    { name: "[Content_Types].xml", data: utf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`) },
    { name: "_rels/.rels", data: utf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`) },
    { name: "xl/workbook.xml", data: utf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`) },
    { name: "xl/_rels/workbook.xml.rels", data: utf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`) },
    { name: "xl/styles.xml", data: utf8(styles) },
    ...sheetXml.map((x, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: utf8(x) })),
  ];
  return makeZip(files, when);
}
