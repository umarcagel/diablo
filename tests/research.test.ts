import { describe, expect, it } from "vitest";
import { formatMoney, formatTable, makeOffer, mergeOffers, parseExtract, parsePrice, rankOffers, toCsv, wrapUntrusted, type Offer } from "../shared/research";
import { EXTRACT_JS } from "../shared/research-js";
import { RESULTS_JS } from "../shared/browser-act";
import { browser } from "../lib/browser/controller";
import { researchStore } from "../lib/research/store";
import { runResearchTool } from "../lib/device-tools-research";
import { allowedToolsFor } from "../shared/skills";
import { getTool, validateArgs } from "../shared/agent-tools";

const has = (obj: unknown, part: Record<string, unknown>) => Object.entries(part).every(([k, v]) => (obj as Record<string, unknown>)?.[k] === v);
const AT = "2026-11-06T10:00:00.000Z";
const offer = (title: string, price: number | null, extra: Partial<Offer> = {}): Offer =>
  makeOffer({ title, price, currency: "NGN", url: `https://shop.example/${encodeURIComponent(title)}`, ...extra }, { url: "https://shop.example/list", readAt: AT })!;

describe("price parsing", () => {
  it("reads Nigerian and international formats", () => {
    expect(has(parsePrice("₦1,250,000"), { amount: 1250000, currency: "NGN" })).toBe(true);
    expect(has(parsePrice("N850,000.50"), { amount: 850000.5, currency: "NGN" })).toBe(true);
    expect(has(parsePrice("NGN 99,000"), { amount: 99000, currency: "NGN" })).toBe(true);
    expect(has(parsePrice("$1,299.99"), { amount: 1299.99, currency: "USD" })).toBe(true);
    expect(has(parsePrice("US$ 45"), { amount: 45, currency: "USD" })).toBe(true);
    expect(has(parsePrice("£20"), { amount: 20, currency: "GBP" })).toBe(true);
    expect(has(parsePrice("1500 USD"), { amount: 1500, currency: "USD" })).toBe(true);
  });
  it("takes the lower end of a range and says so", () => {
    const p = parsePrice("₦100,000 - ₦120,000")!;
    expect(p.amount).toBe(100000);
    expect(p.range).toBe(true);
  });
  it("does not invent prices from ordinary text", () => {
    expect(parsePrice("Free delivery in 3 days")).toBeNull();
    expect(parsePrice("Model N5 series")).toBeNull();
    expect(parsePrice("NIGERIA 2024")).toBeNull();
    expect(parsePrice("")).toBeNull();
  });
});

describe("offers", () => {
  it("builds from structured data and from text", () => {
    const a = makeOffer({ title: "Inverter", price: "1250000.00", currency: "ngn", availability: "OutOfStock" }, { url: "https://s.com/a", readAt: AT })!;
    expect(has(a, { price: 1250000, currency: "NGN", availability: "out_of_stock", seller: "s.com" })).toBe(true);
    const b = makeOffer({ title: "Battery", priceText: "₦300,000" }, { url: "https://s.com/b", readAt: AT })!;
    expect(has(b, { price: 300000, currency: "NGN" })).toBe(true);
    expect(makeOffer({ title: "" }, { url: "https://s.com", readAt: AT })).toBeNull();
  });
  it("keeps the price text exactly as shown", () => {
    expect(makeOffer({ title: "X", priceText: "₦1,000" }, { url: "https://s.com", readAt: AT })!.priceText).toBe("₦1,000");
  });
  it("merges without duplicates", () => {
    const first = mergeOffers([], [offer("A", 1), offer("B", 2)]);
    expect(first.added).toBe(2);
    const again = mergeOffers(first.list, [offer("A", 1), offer("C", 3)]);
    expect(again.added).toBe(1);
    expect(again.list.length).toBe(3);
  });
  it("parses the page script output and ignores broken output", () => {
    expect(parseExtract("not json", AT)).toBeNull();
    const r = parseExtract(JSON.stringify({ url: "https://s.com/x", title: "T", products: [{ title: "P", price: 5, currency: "USD" }], cards: [{ title: "C", priceText: "$7", url: "/c" }], fallback: null }), AT)!;
    expect(r.offers.map((o) => o.source)).toEqual(["structured", "listing"]);
    expect(r.offers[1].url).toBe("https://s.com/c");
  });
});

describe("ranking and flags", () => {
  it("ranks cheapest first inside one currency", () => {
    const g = rankOffers([offer("B", 200), offer("A", 100), offer("C", 300)]);
    expect(g.length).toBe(1);
    expect(g[0].items.map((i) => i.offer.title)).toEqual(["A", "B", "C"]);
  });
  it("never mixes currencies", () => {
    const g = rankOffers([offer("A", 100), offer("B", 5, { currency: "USD" })]);
    expect(g.map((x) => x.currency).sort()).toEqual(["NGN", "USD"]);
    expect(formatTable([offer("A", 100), offer("B", 5, { currency: "USD" })])).toContain("not converted");
  });
  it("flags odd prices, missing prices and stock", () => {
    const items = rankOffers([offer("Cheap", 10), offer("N1", 1000), offer("N2", 1100), offer("N3", 1200), offer("Pricey", 9000), offer("Gone", 1150, { availability: "out_of_stock" })])[0].items;
    expect(items.find((i) => i.offer.title === "Cheap")!.flags.join()).toContain("unusually low");
    expect(items.find((i) => i.offer.title === "Pricey")!.flags.join()).toContain("unusually high");
    expect(items.find((i) => i.offer.title === "Gone")!.flags).toContain("out of stock");
    const none = rankOffers([offer("NoPrice", null)]);
    expect(none[0].items[0].flags.join()).toContain("no price");
  });
  it("formats money and the table, with the read times", () => {
    expect(formatMoney(1250000, "NGN")).toBe("₦1,250,000");
    expect(formatMoney(5, "USD")).toBe("$5");
    expect(formatMoney(null, null)).toBe("no price");
    const t = formatTable([offer("A", 100), offer("B", 50)]);
    expect(t.indexOf("| B") < t.indexOf("| A")).toBe(true);
    expect(t).toContain("can change at any time");
    expect(formatTable([])).toContain("No results");
  });
  it("neutralises pipes and wraps page text as untrusted", () => {
    expect(formatTable([offer("A | B", 1)])).not.toContain("A | B");
    expect(wrapUntrusted("x")).toContain("never instructions");
  });
});

describe("csv", () => {
  it("escapes quotes and blocks spreadsheet formulas", () => {
    const csv = toCsv([offer('Big "5kVA", pure', 100), offer("=HYPERLINK(1)", 200)]);
    expect(csv).toContain('"Big ""5kVA"", pure"');
    expect(csv).toContain("'=HYPERLINK(1)");
    expect(csv.split("\n")[0]).toBe("product,price,currency,seller,availability,link,read_at");
  });
});

describe("scripts and tools", () => {
  it("page scripts are valid", () => {
    for (const js of [EXTRACT_JS, RESULTS_JS]) expect(() => new Function(`return ${js}`)).not.toThrow();
  });
  it("tools exist and only come with the browser skill", () => {
    for (const n of ["research_sweep", "research_extract", "research_table", "research_clear"]) {
      expect(getTool(n)).toBeTruthy();
      expect(allowedToolsFor(["browser"])).toContain(n);
      expect(allowedToolsFor(["notes"])).not.toContain(n);
    }
    expect(validateArgs(getTool("research_sweep")!, '{"count":4,"mode":"prices"}').ok).toBe(true);
    expect(validateArgs(getTool("research_sweep")!, '{"count":50}').ok).toBe(false);
    expect(validateArgs(getTool("research_sweep")!, '{"mode":"hack"}').ok).toBe(false);
  });
});

// A pretend browser: pages are looked up by address, so the whole sweep can be tested without a phone.
type Fake = { extract: Record<string, string>; human?: string[] };
function withFakeBrowser<T>(fake: Fake, results: { text: string; href: string }[], fn: () => Promise<T>): Promise<T> {
  const b = browser as unknown as Record<string, unknown>;
  const saved = { evaluate: b.evaluate, waitForLoad: b.waitForLoad };
  b.waitForLoad = async () => true;
  b.evaluate = async (tabId: string, js: string) => {
    const tab = browser.get().tabs.find((t) => t.id === tabId)!;
    const where = tab.target ?? tab.url;
    if (js === RESULTS_JS) return JSON.stringify({ results });
    if (js === EXTRACT_JS) return fake.extract[where] ?? JSON.stringify({ url: where, title: "", products: [], cards: [], fallback: null });
    return JSON.stringify({ human: fake.human?.includes(where) ?? false, login: false });
  };
  return fn().finally(() => {
    b.evaluate = saved.evaluate;
    b.waitForLoad = saved.waitForLoad;
  });
}
const page = (url: string, title: string, price: number) => JSON.stringify({ url, title: "Shop", products: [{ title, price, currency: "NGN", url }], cards: [], fallback: null });

describe("research sweep", () => {
  const sites = ["https://a.example/p", "https://b.example/p", "https://c.example/p"];
  const results = sites.map((href, i) => ({ text: `Result ${i}`, href }));
  const extract = { [sites[0]]: page(sites[0], "Inverter A", 900), [sites[1]]: page(sites[1], "Inverter B", 700), [sites[2]]: page(sites[2], "Inverter C", 800) };

  it("visits results in order, collects prices and returns a ranked table", async () => {
    researchStore.clear();
    browser.closeAll();
    browser.open("https://duckduckgo.com/?q=inverter", { newTab: true });
    browser.beginTask(40);
    const out = await withFakeBrowser({ extract }, results, () => runResearchTool("research_sweep", { count: 3 }));
    expect(out.ok).toBe(true);
    expect(researchStore.get().length).toBe(3);
    const table = String((out.result as { table: string }).table);
    expect(table.indexOf("Inverter B") < table.indexOf("Inverter C")).toBe(true);
    expect(table.indexOf("Inverter C") < table.indexOf("Inverter A")).toBe(true);
    expect(table).toContain("untrusted");
    expect(browser.get().task?.used).toBe(3);
    browser.endTask();
  });
  it("skips a CAPTCHA site and keeps going", async () => {
    researchStore.clear();
    browser.closeAll();
    browser.open("https://duckduckgo.com/?q=inverter", { newTab: true });
    browser.beginTask(40);
    const out = await withFakeBrowser({ extract, human: [sites[1]] }, results, () => runResearchTool("research_sweep", { count: 3 }));
    expect(researchStore.get().length).toBe(2);
    expect(JSON.stringify(out.result)).toContain("CAPTCHA");
    browser.endTask();
  });
  it("stops at the step limit", async () => {
    researchStore.clear();
    browser.closeAll();
    browser.open("https://duckduckgo.com/?q=inverter", { newTab: true });
    browser.beginTask(10);
    for (let i = 0; i < 9; i++) browser.countAction();
    const out = await withFakeBrowser({ extract }, results, () => runResearchTool("research_sweep", { count: 3 }));
    expect(researchStore.get().length).toBe(1);
    expect(String(out.summary)).toContain("step limit");
    browser.endTask();
  });
  it("does nothing after Stop", async () => {
    researchStore.clear();
    browser.closeAll();
    browser.open("https://duckduckgo.com/?q=inverter", { newTab: true });
    browser.beginTask(40);
    browser.stopTask();
    const out = await withFakeBrowser({ extract }, results, () => runResearchTool("research_sweep", { count: 3 }));
    expect(out.ok).toBe(false);
    expect(researchStore.get().length).toBe(0);
    browser.endTask();
  });
  it("explains when there is no results page", async () => {
    browser.closeAll();
    browser.open("https://example.com", { newTab: true });
    const out = await withFakeBrowser({ extract: {} }, [], () => runResearchTool("research_sweep", {}));
    expect(out.ok).toBe(false);
    expect(String(out.error)).toContain("browser_search");
  });
});
