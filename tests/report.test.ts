import { describe, expect, it } from "vitest";
import { crc32, makeZip, toBase64, utf8 } from "../shared/zip";
import { buildXlsx, colName, sheetNames } from "../shared/xlsx";
import { csvBytes, fileName, normalizeSpec, reportFromOffers, reportFromRows, sheetRows, specToCsv, specToPdfJson, specToXlsx, type ReportSpec } from "../shared/report";
import { makeOffer, type Offer } from "../shared/research";
import { runReportTool } from "../lib/device-tools-report";
import { reportStore } from "../lib/report/store";
import { allowedToolsFor } from "../shared/skills";
import { getTool, validateArgs } from "../shared/agent-tools";

const AT = "2026-11-07T08:00:00.000Z";
const offer = (title: string, price: number | null, extra: Record<string, unknown> = {}): Offer =>
  makeOffer({ title, price, currency: "NGN", seller: "Shop", url: `https://shop.example/${encodeURIComponent(title)}`, ...extra }, { url: "https://shop.example/list", readAt: AT })!;
const text = (u: Uint8Array) => new TextDecoder().decode(u);

describe("zip and xlsx", () => {
  it("crc32 matches the known value", () => {
    expect(crc32(utf8("123456789"))).toBe(0xcbf43926);
  });
  it("zip starts with PK and lists its files", () => {
    const z = makeZip([{ name: "a.txt", data: utf8("hello") }], new Date(AT));
    expect(z[0]).toBe(0x50);
    expect(z[1]).toBe(0x4b);
    expect(text(z).includes("a.txt")).toBe(true);
  });
  it("column letters and sheet names are valid", () => {
    expect(colName(0)).toBe("A");
    expect(colName(26)).toBe("AA");
    const names = sheetNames(["Prices: NGN/USD?", "Prices: NGN/USD?", "x".repeat(50)]);
    expect(names.every((n) => n.length <= 31 && !/[:\\/?*\[\]]/.test(n))).toBe(true);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(3);
  });
  it("xlsx never turns text into a formula", () => {
    const x = text(buildXlsx([{ name: "S", columns: [{ title: "A", kind: "text" }], rows: [["=HYPERLINK(\"http://evil\")"], [{ text: "x", url: "javascript:alert(1)" }]] }], new Date(AT)));
    expect(x.includes("<f>")).toBe(false);
  });
});

describe("report builders", () => {
  const spec = reportFromOffers([offer("Inverter 5kVA", 900000), offer("Inverter 3kVA", 500000, { url: "https://b.example/x" }), offer("No price", null)], { title: "Inverter prices", summary: ["Cheapest is 3kVA."], createdAt: AT });
  it("has a table per currency group, cheapest first", () => {
    const t = spec.sections.find((s) => s.table)!.table!;
    expect(t.rows[0][1]).toBe("Inverter 3kVA");
  });
  it("file names are safe", () => {
    expect(fileName("a/b:c*", "pdf", AT)).toBe("a b c 2026-11-07.pdf");
    expect(fileName("///", "csv", "bad")).toBe("Report.csv");
  });
  it("csv neutralises formulas and keeps a UTF-8 marker", () => {
    const s = reportFromRows({ title: "T", columns: ["a"], rows: [["=1+1"], ["x,y"]], createdAt: AT });
    const csv = specToCsv(s);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.includes("'=1+1")).toBe(true);
    expect(csv.includes('"x,y"')).toBe(true);
    expect(csvBytes(s)[0]).toBe(0xef);
  });
  it("limits are enforced", () => {
    const big: ReportSpec = { title: "x".repeat(500), createdAt: AT, sections: [{ table: { columns: [{ title: "c" }], rows: Array.from({ length: 900 }, () => ["y".repeat(900)]) } }] };
    const n = normalizeSpec(big);
    expect(n.title.length <= 100).toBe(true);
    expect(n.sections[0].table!.rows.length).toBe(500);
    expect((n.sections[0].table!.rows[0][0] as string).length <= 300).toBe(true);
  });
  it("pdf json turns links into numbered sources", () => {
    const j = specToPdfJson(spec);
    expect(j.sources.length > 0).toBe(true);
    expect(j.sections.some((s) => s.table?.rows[0].includes("[1]"))).toBe(true);
  });
  it("xlsx and sheet rows build", () => {
    expect(specToXlsx(spec, new Date(AT))[0]).toBe(0x50);
    expect(sheetRows(spec)[0][1]).toBe("Product");
  });
});

describe("report tools", () => {
  const files: string[] = [];
  const native = {
    renderReportPdf: async () => "UERG",
    saveFile: async (name: string) => (files.push(name), { uri: `content://x/${name}`, path: `Download/Diablo Reports/${name}` }),
    shareUri: () => true,
    openUri: () => true,
  };
  const deps = (o: Record<string, unknown> = {}) => ({ native: () => native, offers: () => [offer("A", 100), offer("B", 200)], now: () => new Date(AT), ...o });
  it("tools only come with the reports skill and validate", () => {
    for (const n of ["report_create", "report_open", "report_to_google"]) {
      expect(getTool(n)).toBeTruthy();
      expect(allowedToolsFor(["reports"])).toContain(n);
      expect(allowedToolsFor(["notes"])).not.toContain(n);
    }
    expect(validateArgs(getTool("report_create")!, '{"title":"x","format":"doc"}').ok).toBe(false);
    expect(getTool("report_create")!.confirm).toBe("ask");
    expect(getTool("report_to_google")!.confirm).toBe("ask");
  });
  it("makes all three formats and saves them", async () => {
    files.length = 0;
    const out = await runReportTool("report_create", { title: "Prices", format: "all" }, async () => true, deps());
    expect(out.ok).toBe(true);
    expect(files.length).toBe(3);
    expect(reportStore.get()!.files.length).toBe(3);
  });
  it("does nothing when the user declines", async () => {
    files.length = 0;
    const out = await runReportTool("report_create", { title: "Prices", format: "csv" }, async () => false, deps());
    expect(out.ok).toBe(false);
    expect(files.length).toBe(0);
  });
  it("a failing PDF does not stop the Excel file", async () => {
    const out = await runReportTool("report_create", { title: "P", format: "all" }, async () => true, deps({ native: () => ({ ...native, renderReportPdf: async () => { throw new Error("boom"); } }) }));
    expect(out.ok).toBe(true);
    expect((out.result!.problems as string[]).length).toBe(1);
    expect((out.result!.files as unknown[]).length).toBe(2);
  });
  it("without the native module the Excel and CSV still work", async () => {
    const out = await runReportTool("report_create", { title: "P", format: "xlsx" }, async () => true, deps({ native: () => null }));
    expect(out.ok).toBe(true);
    expect(out.result!.folder).toBe(null);
  });
  it("asks for data when nothing was collected", async () => {
    const out = await runReportTool("report_create", { title: "P", source: "results" }, async () => true, deps({ offers: () => [] }));
    expect(out.ok).toBe(false);
  });
  it("a table report uses the AI's rows", async () => {
    const out = await runReportTool("report_create", { title: "T", format: "csv", source: "table", columns: '["Item","Price"]', rows: '[["Rice",1200]]' }, async () => true, deps({ offers: () => [] }));
    expect(out.ok).toBe(true);
    expect(reportStore.get()!.spec.sections[0].table!.rows[0][1]).toBe(1200);
  });
  it("share, open and Google", async () => {
    await runReportTool("report_create", { title: "G", format: "pdf" }, async () => true, deps());
    expect((await runReportTool("report_open", { action: "share" }, async () => true, deps())).ok).toBe(true);
    const calls: string[] = [];
    const google = async (a: string) => (calls.push(a), { ok: true as const, data: { url: "u" } });
    expect((await runReportTool("report_to_google", { target: "sheet" }, async () => true, deps({ google }))).ok).toBe(true);
    expect((await runReportTool("report_to_google", { target: "drive" }, async () => true, deps({ google }))).ok).toBe(true);
    expect((await runReportTool("report_to_google", { target: "drive" }, async () => false, deps({ google }))).ok).toBe(false);
    expect(calls).toEqual(["sheets.create", "drive.upload"]);
    const nogoogle = async () => ({ ok: false as const, error: "Google is not connected yet." });
    expect((await runReportTool("report_to_google", { target: "sheet" }, async () => true, deps({ google: nogoogle }))).error).toContain("not connected");
  });
  it("open before any report says so", async () => {
    reportStore.clear();
    expect((await runReportTool("report_open", {}, async () => true, deps())).ok).toBe(false);
  });
  it("toBase64 round trips", () => {
    expect(toBase64(utf8("Hi!"))).toBe("SGkh");
  });
});
