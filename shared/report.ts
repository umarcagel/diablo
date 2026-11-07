/**
 * Reports (phase 6). One description of a report (title, text, tables) that becomes a PDF, an Excel file,
 * a CSV file or Google Sheet rows. Pure code, unit tested.
 */
import { formatMoney, rankOffers, type Offer } from "./research";
import { buildXlsx, type XSheet } from "./xlsx";
import { utf8 } from "./zip";

export type ReportCell = string | number | null | { text: string; url: string };
export type ReportColumn = { title: string; kind?: "text" | "money" | "number" | "link"; currency?: string | null; weight?: number; align?: "left" | "right" };
export type ReportTable = { columns: ReportColumn[]; rows: ReportCell[][] };
export type ReportSection = { heading?: string; paragraphs?: string[]; table?: ReportTable };
export type ReportSpec = { title: string; subtitle?: string; createdAt: string; sections: ReportSection[]; footnote?: string };

export const REPORT_LIMITS = { rows: 500, cell: 300, paragraph: 2000, paragraphs: 40, sections: 12, columns: 10 };
export type ReportFormat = "pdf" | "xlsx" | "csv";
export const FORMAT_INFO: Record<ReportFormat, { ext: string; mime: string; label: string }> = {
  pdf: { ext: "pdf", mime: "application/pdf", label: "PDF" },
  xlsx: { ext: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", label: "Excel" },
  csv: { ext: "csv", mime: "text/csv", label: "CSV" },
};

const clean = (s: unknown, n: number) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[ \t]+/g, " ").trim().slice(0, n);

/** Keeps a report inside sensible limits and removes anything a file format cannot hold. */
export function normalizeSpec(spec: ReportSpec): ReportSpec {
  const sections: ReportSection[] = [];
  for (const s of spec.sections.slice(0, REPORT_LIMITS.sections)) {
    const out: ReportSection = {};
    if (s.heading) out.heading = clean(s.heading, 100);
    const paras = (s.paragraphs ?? []).map((p) => clean(p, REPORT_LIMITS.paragraph)).filter(Boolean).slice(0, REPORT_LIMITS.paragraphs);
    if (paras.length) out.paragraphs = paras;
    if (s.table && s.table.columns.length) {
      const columns = s.table.columns.slice(0, REPORT_LIMITS.columns).map((c) => ({ ...c, title: clean(c.title, 60) || " " }));
      const rows = s.table.rows.slice(0, REPORT_LIMITS.rows).map((r) =>
        columns.map((_, i) => {
          const v = r[i];
          if (v == null) return null;
          if (typeof v === "number") return Number.isFinite(v) ? v : null;
          if (typeof v === "object") return { text: clean(v.text, 120), url: clean(v.url, 500) };
          return clean(v, REPORT_LIMITS.cell);
        }),
      );
      out.table = { columns, rows };
    }
    if (out.heading || out.paragraphs || out.table) sections.push(out);
  }
  return { title: clean(spec.title, 100) || "Report", subtitle: spec.subtitle ? clean(spec.subtitle, 200) : undefined, createdAt: spec.createdAt, sections, footnote: spec.footnote ? clean(spec.footnote, 400) : undefined };
}

const dateOf = (iso: string) => (Number.isNaN(new Date(iso).getTime()) ? "" : iso.slice(0, 10));

/** A safe file name, for example "Inverter prices 2026-11-07.pdf". */
export function fileName(title: string, ext: string, createdAt: string): string {
  const base = clean(title, 50).replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").replace(/^\.+/, "").trim() || "Report";
  const day = dateOf(createdAt);
  return `${base}${day ? ` ${day}` : ""}.${ext}`;
}

/** The price comparison as a report: one table per currency, cheapest first, with every figure linked to its page. */
export function reportFromOffers(offers: Offer[], opts: { title: string; summary?: string[]; createdAt: string }): ReportSpec {
  const sections: ReportSection[] = [];
  if (opts.summary?.length) sections.push({ heading: "Summary", paragraphs: opts.summary });
  const groups = rankOffers(offers);
  const multi = groups.length > 1;
  for (const g of groups) {
    const money = g.currency !== "none" && g.currency !== "unknown" ? g.currency : null;
    sections.push({
      heading: multi ? (g.currency === "none" ? "No price found" : g.currency === "unknown" ? "Currency not stated" : `Prices in ${g.currency}`) : undefined,
      table: {
        columns: [
          { title: "#", kind: "number", weight: 0.5, align: "right" },
          { title: "Product", weight: 4 },
          { title: "Price", kind: "money", currency: money, weight: 1.6, align: "right" },
          { title: "Seller", weight: 1.6 },
          { title: "Notes", weight: 2 },
          { title: "Source", kind: "link", weight: 1 },
          { title: "Read at", weight: 1.3 },
        ],
        rows: g.items.map((r, i) => [i + 1, r.offer.title, r.offer.price, r.offer.seller, r.flags.join("; "), { text: r.offer.seller || "link", url: r.offer.url }, r.offer.readAt.slice(0, 16).replace("T", " ")]),
      },
    });
  }
  return normalizeSpec({
    title: opts.title,
    subtitle: `${offers.length} result${offers.length === 1 ? "" : "s"} collected by Diablo AI`,
    createdAt: opts.createdAt,
    sections,
    footnote: "Prices were read from each page when Diablo visited it and can change at any time. Different currencies are not converted. Check unusual prices before relying on them.",
  });
}

/** A report from a table the AI composed, plus optional written paragraphs. */
export function reportFromRows(opts: { title: string; columns?: string[]; rows?: (string | number | null)[][]; paragraphs?: string[]; createdAt: string }): ReportSpec {
  const sections: ReportSection[] = [];
  if (opts.paragraphs?.length) sections.push({ paragraphs: opts.paragraphs });
  if (opts.rows?.length) {
    const width = Math.max(opts.columns?.length ?? 0, ...opts.rows.map((r) => r.length));
    const columns: ReportColumn[] = Array.from({ length: width }, (_, i) => {
      const title = opts.columns?.[i] ?? `Column ${i + 1}`;
      const numeric = opts.rows!.every((r) => r[i] == null || typeof r[i] === "number");
      return { title, kind: numeric ? "number" : "text", align: numeric ? "right" : "left" };
    });
    sections.push({ table: { columns, rows: opts.rows } });
  }
  return normalizeSpec({ title: opts.title, createdAt: opts.createdAt, sections });
}

// ---------- CSV ----------
const csvCell = (v: string) => {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const plain = (v: ReportCell): string => (v == null ? "" : typeof v === "object" ? v.url : String(v));

/** CSV that opens correctly in Excel (UTF-8 with a marker), formulas neutralised. Several tables are separated by a blank line. */
export function specToCsv(spec: ReportSpec): string {
  const lines: string[] = [];
  for (const s of spec.sections) {
    if (!s.table) continue;
    if (lines.length) lines.push("");
    if (s.heading) lines.push(csvCell(s.heading));
    lines.push(s.table.columns.map((c) => csvCell(c.title)).join(","));
    for (const r of s.table.rows) lines.push(r.map((v) => (typeof v === "number" ? String(v) : csvCell(plain(v)))).join(","));
  }
  if (!lines.length) {
    // No table: the written part as one column.
    lines.push("Text");
    for (const s of spec.sections) for (const p of s.paragraphs ?? []) lines.push(csvCell(p));
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}
export const csvBytes = (spec: ReportSpec): Uint8Array => utf8(specToCsv(spec));

// ---------- Excel ----------
export function specToXlsx(spec: ReportSpec, when: Date = new Date()): Uint8Array {
  const sheets: XSheet[] = [];
  let n = 0;
  for (const s of spec.sections) {
    if (!s.table) continue;
    n += 1;
    sheets.push({
      name: s.heading ?? (spec.sections.filter((x) => x.table).length > 1 ? `Table ${n}` : "Report"),
      columns: s.table.columns.map((c) => ({ title: c.title, kind: c.kind === "money" ? "money" : c.kind === "number" ? "number" : "text", currency: c.currency })),
      rows: s.table.rows,
    });
  }
  const notes: string[][] = [[spec.title]];
  if (spec.subtitle) notes.push([spec.subtitle]);
  notes.push([`Created ${spec.createdAt.slice(0, 16).replace("T", " ")}`]);
  for (const s of spec.sections) for (const p of s.paragraphs ?? []) notes.push([p]);
  if (spec.footnote) notes.push([spec.footnote]);
  if (notes.length > 3 || !sheets.length) sheets.push({ name: "Notes", columns: [{ title: "Notes", width: 90 }], rows: notes });
  return buildXlsx(sheets, when);
}

// ---------- PDF (laid out by the phone) ----------
export type PdfJson = {
  title: string;
  subtitle: string;
  landscape: boolean;
  sections: { heading: string; paragraphs: string[]; table: { columns: { title: string; weight: number; align: "left" | "right" }[]; rows: string[][] } | null }[];
  sources: { n: number; url: string }[];
  footer: string;
};

export function specToPdfJson(spec: ReportSpec): PdfJson {
  const sources: { n: number; url: string }[] = [];
  const sourceNo = (url: string) => {
    let s = sources.find((x) => x.url === url);
    if (!s) {
      s = { n: sources.length + 1, url };
      sources.push(s);
    }
    return s.n;
  };
  const widest = Math.max(0, ...spec.sections.map((s) => s.table?.columns.length ?? 0));
  const sections = spec.sections.map((s) => ({
    heading: s.heading ?? "",
    paragraphs: s.paragraphs ?? [],
    table: s.table
      ? {
          columns: s.table.columns.map((c) => ({ title: c.title, weight: c.weight ?? (c.kind === "number" ? 0.7 : 1.5), align: (c.align ?? (c.kind === "money" || c.kind === "number" ? "right" : "left")) as "left" | "right" })),
          rows: s.table.rows.map((r) =>
            r.map((v, i) => {
              const col = s.table!.columns[i];
              if (v == null) return "";
              if (typeof v === "number") return col.kind === "money" ? formatMoney(v, col.currency ?? null) : String(v);
              if (typeof v === "object") return `[${sourceNo(v.url)}]`;
              return v;
            }),
          ),
        }
      : null,
  }));
  return { title: spec.title, subtitle: spec.subtitle ?? "", landscape: widest > 5, sections, sources, footer: `${spec.footnote ?? ""}`.trim() };
}

// ---------- Google Sheets ----------
/** Rows for a Google Sheet: the first table with its header, or the written part when there is no table. */
export function sheetRows(spec: ReportSpec): (string | number)[][] {
  const t = spec.sections.find((s) => s.table)?.table;
  if (!t) return [["Text"], ...spec.sections.flatMap((s) => s.paragraphs ?? []).map((p) => [p])];
  return [t.columns.map((c) => c.title), ...t.rows.map((r) => r.map((v) => (v == null ? "" : typeof v === "number" ? v : typeof v === "object" ? v.url : v)))];
}

/** A short text version, for showing in the chat. */
export function specToText(spec: ReportSpec, maxRows = 8): string {
  const out: string[] = [spec.title];
  for (const s of spec.sections) {
    if (s.heading) out.push(s.heading);
    for (const p of s.paragraphs ?? []) out.push(p);
    if (s.table) {
      out.push(s.table.columns.map((c) => c.title).join(" | "));
      for (const r of s.table.rows.slice(0, maxRows)) out.push(r.map((v, i) => (v == null ? "" : typeof v === "number" ? (s.table!.columns[i].kind === "money" ? formatMoney(v, s.table!.columns[i].currency ?? null) : String(v)) : typeof v === "object" ? v.text : v)).join(" | "));
      if (s.table.rows.length > maxRows) out.push(`(${s.table.rows.length - maxRows} more rows)`);
    }
  }
  return out.join("\n");
}
