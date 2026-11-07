import { describe, expect, it } from "vitest";
import { RELEASES, TESTER_GUIDE, compareVersions, releaseSections, releasesSince } from "../shared/whats-new";
import { parseStoredOffers, serializeOffers } from "../shared/research-persist";
import { parseStoredReport, serializeReport } from "../shared/report-persist";
import { reportFromRows } from "../shared/report";
import { makeOffer } from "../shared/research";
import { startResearchPersistence } from "../lib/research/persist";
import { researchStore } from "../lib/research/store";
import { reportStore, startReportPersistence } from "../lib/report/store";
import { runReportTool } from "../lib/device-tools-report";
import config from "../package.json";

const AT = "2026-11-07T08:00:00.000Z";
const offer = (t: string, p: number | null) => makeOffer({ title: t, price: p, currency: "NGN", seller: "S", url: `https://s.example/${t}` }, { url: "https://s.example/l", readAt: AT })!;
const memory = () => {
  const m = new Map<string, string>();
  return { m, getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v), removeItem: async (k: string) => void m.delete(k) };
};
const tick = () => new Promise((r) => setTimeout(r, 5));

describe("what's new", () => {
  it("compares versions numerically", () => {
    expect(compareVersions("1.9.0", "1.10.0")).toBe(-1);
    expect(compareVersions("1.33.0", "1.33.0")).toBe(0);
    expect(compareVersions("2.0.0", "1.99.9")).toBe(1);
  });
  it("shows only what is new, never future versions, and one item for a first look", () => {
    expect(releasesSince("1.30.0", "1.32.0").map((r) => r.version)).toEqual(["1.32.0", "1.31.0"]);
    expect(releasesSince("1.33.0", "1.33.0")).toEqual([]);
    expect(releasesSince(null, "1.33.0").length).toBe(1);
    expect(releasesSince("1.20.0", "1.31.0").every((r) => compareVersions(r.version, "1.31.0") <= 0)).toBe(true);
  });
  it("the newest note matches the app version and everything is filled in", () => {
    expect(RELEASES[0].version).toBe(config.version);
    expect(RELEASES.every((r) => r.title && r.items.length)).toBe(true);
    expect(releaseSections(RELEASES).length).toBe(RELEASES.length);
  });
  it("the guide covers privacy and never contains a key", () => {
    const all = TESTER_GUIDE.map((s) => `${s.heading} ${s.lines.join(" ")}`).join(" ");
    expect(/privacy/i.test(all)).toBe(true);
    expect(/sk-|AIza|gsk_/.test(all)).toBe(false);
  });
});

describe("saved prices", () => {
  it("round trip and bad data give an empty list", () => {
    const back = parseStoredOffers(serializeOffers([offer("a", 100), offer("b", null)]));
    expect(back.length).toBe(2);
    expect(back[0].price).toBe(100);
    for (const raw of [null, "", "{", "[]", '{"v":9,"offers":[]}', '{"v":1,"offers":"x"}', '{"v":1,"offers":[null,1,{"title":{}},{"title":"ok","url":"javascript:alert(1)"}]}']) expect(() => parseStoredOffers(raw)).not.toThrow();
    const odd = parseStoredOffers('{"v":1,"offers":[{"title":"ok","price":5,"url":"javascript:alert(1)"}]}');
    expect(odd.every((o) => /^https?:/.test(o.url))).toBe(true);
  });
  it("come back after a restart and Clear wipes them", async () => {
    const kv = memory();
    researchStore.clear();
    await startResearchPersistence(kv);
    researchStore.add([offer("x", 5)]);
    await tick();
    expect(kv.m.get("diablo.research.v1")!.includes('"x"')).toBe(true);
    researchStore.clear();
    await tick();
    expect(parseStoredOffers(kv.m.get("diablo.research.v1")).length).toBe(0);
  });
});

describe("saved report", () => {
  it("round trips without file contents and rejects junk", () => {
    const spec = reportFromRows({ title: "T", columns: ["a"], rows: [["x"]], createdAt: AT });
    const raw = serializeReport(spec, [{ format: "csv", name: "T.csv", mime: "text/csv", uri: "content://x", path: "p" }]);
    expect(raw.includes("base64")).toBe(false);
    expect(parseStoredReport(raw)!.files[0].name).toBe("T.csv");
    for (const j of [null, "", "{", "[]", '{"v":1}', '{"v":1,"spec":{"sections":[]},"files":[{"format":"exe","name":"a","mime":"b"}]}']) expect(parseStoredReport(j)).toBe(null);
  });
  it("is back after a restart, can be shared, and a Drive upload remakes the file", async () => {
    const kv = memory();
    reportStore.clear();
    await startReportPersistence(kv);
    const calls: string[] = [];
    const native = { renderReportPdf: async () => "UERG", saveFile: async (n: string) => ({ uri: `content://${n}`, path: n }), shareUri: () => (calls.push("share"), true), openUri: () => true };
    const deps = { native: () => native, offers: () => [offer("a", 1)], now: () => new Date(AT) };
    await runReportTool("report_create", { title: "R", format: "xlsx" }, async () => true, deps);
    await tick();
    // "restart": a fresh store reads what was saved
    reportStore.clear();
    await tick();
    expect(kv.m.has("diablo.report.v1")).toBe(false);
    await runReportTool("report_create", { title: "R", format: "xlsx" }, async () => true, deps);
    await tick();
    const saved = kv.m.get("diablo.report.v1")!;
    const kv2 = memory();
    kv2.m.set("diablo.report.v1", saved);
    (reportStore as unknown as { clear(): void }).clear();
    await startReportPersistence(kv2);
    expect(reportStore.get()!.files[0].base64).toBe("");
    expect((await runReportTool("report_open", { action: "share" }, async () => true, deps)).ok).toBe(true);
    let uploaded = "";
    const google = async (a: string, p: Record<string, unknown>) => (a === "drive.upload" && (uploaded = String(p.base64)), { ok: true as const, data: {} });
    expect((await runReportTool("report_to_google", { target: "drive", format: "xlsx" }, async () => true, { ...deps, google })).ok).toBe(true);
    expect(uploaded.startsWith("UEs")).toBe(true); // a real .xlsx (zip) made again from the saved report
  });
});
