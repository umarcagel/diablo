import { describe, expect, it } from "vitest";
import { buildReport, dueForRun, findPrices, htmlToText, localExtract, newItems, newLines, normalizeTarget, parseAiEntries, parseTelegram, parseYoutubeFeed, priceLines } from "../shared/monitor";

describe("monitor targets", () => {
  it("normalises telegram, youtube and web targets", () => {
    expect(normalizeTarget("telegram", "https://t.me/s/shop_ng1")).toEqual({ ok: true, target: "shop_ng1", label: "Telegram @shop_ng1" });
    expect(normalizeTarget("telegram", "@shop_ng1").ok).toBe(true);
    expect(normalizeTarget("telegram", "x").ok).toBe(false);
    expect(normalizeTarget("youtube", "https://youtube.com/@Some.Channel")).toEqual({ ok: true, target: "@Some.Channel", label: "YouTube @Some.Channel" });
    expect(normalizeTarget("youtube", "UCabcdefghijklmnopqrstuv").ok).toBe(true);
    expect(normalizeTarget("web", "shop.example.com/phones").ok).toBe(true);
    expect(normalizeTarget("web", "http://shop.example.com").ok).toBe(true);
  });
  it("refuses private and blocked addresses", () => {
    expect(normalizeTarget("web", "https://localhost/admin").ok).toBe(false);
    expect(normalizeTarget("web", "https://192.168.1.1").ok).toBe(false);
    const ig = normalizeTarget("web", "https://www.instagram.com/shop");
    expect(ig.ok).toBe(false);
  });
});

describe("price finding", () => {
  it("finds prices in common formats", () => {
    const p = findPrices("iPhone 13 now ₦450,000 or $600; charger N5k; 20 dollars cable; call 08012345678");
    expect(p.map((x) => `${x.currency}${x.value}`).join(",")).toBe("NGN450000,USD600,NGN5000,USD20");
  });
  it("extracts rough entries without AI", () => {
    const e = localExtract({ id: "1", text: "Samsung A06 - ₦150,000\nNew stock arrived", url: "u", date: "" });
    expect(e.length).toBe(1);
    expect(e[0].product).toBe("Samsung A06");
    expect(e[0].price).toBe("NGN 150,000");
  });
});

describe("feeds", () => {
  it("parses a telegram page", () => {
    const html = `<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message" data-post="shop_ng1/42"><div class="tgme_widget_message_text js-message_text" dir="auto">Rice 50kg &amp; beans <b>₦75,000</b><br/>Order now</div><time datetime="2026-11-03T08:00:00+00:00"></time></div></div>`;
    const items = parseTelegram(html, "shop_ng1");
    expect(items.length).toBe(1);
    expect(items[0].id).toBe("shop_ng1/42");
    expect(items[0].text.includes("Rice 50kg & beans")).toBe(true);
    expect(items[0].url).toBe("https://t.me/shop_ng1/42");
  });
  it("parses a youtube feed", () => {
    const xml = `<feed><entry><yt:videoId>abc123</yt:videoId><title>New TV deals</title><published>2026-11-03T07:00:00+00:00</published><media:group><media:description>55 inch TV $399</media:description></media:group></entry></feed>`;
    const items = parseYoutubeFeed(xml);
    expect(items[0].id).toBe("abc123");
    expect(items[0].text.includes("$399")).toBe(true);
  });
  it("turns html into text", () => {
    expect(htmlToText("<style>x{}</style><p>Price&nbsp;<b>$5</b></p><script>bad()</script>")).toBe("Price $5");
  });
});

describe("change detection and reports", () => {
  it("only reports new items and new price lines", () => {
    expect(newItems([{ id: "a", text: "", url: "", date: "" }, { id: "b", text: "", url: "", date: "" }], ["a"]).map((i) => i.id).join()).toBe("b");
    const now = priceLines("Phone $100\nAbout us\nTV $300");
    expect(now.length).toBe(2);
    expect(newLines(now, ["Phone $100"]).join()).toBe("TV $300");
  });
  it("parses AI answers tolerantly", () => {
    const r = parseAiEntries('Sure!\n```json\n[{"product":"TV","price":399,"currency":"USD","source":1},{"bad":1}]\n```', ["u0", "u1"]);
    expect(r?.length).toBe(1);
    expect(r?.[0].price).toBe("USD 399");
    expect(r?.[0].url).toBe("u1");
    expect(parseAiEntries("no list here", [])).toBe(null);
  });
  it("builds a report and knows when a run is due", () => {
    const text = buildReport("2026-11-03", [{ label: "Shop", checked: 2, entries: [{ product: "TV", price: "USD 399", url: "u" }] }, { label: "Bad", checked: 0, entries: [], error: "timeout" }]);
    expect(text.includes("• TV: USD 399")).toBe(true);
    expect(text.includes("Could not check: timeout")).toBe(true);
    expect(dueForRun(null, 0)).toBe(true);
    expect(dueForRun(new Date(0).toISOString(), 10 * 3600 * 1000)).toBe(false);
    expect(dueForRun(new Date(0).toISOString(), 21 * 3600 * 1000)).toBe(true);
  });
});

import { parsePhone } from "../shared/offline";
import { allowedToolsFor } from "../shared/skills";
import { getTool } from "../shared/agent-tools";

describe("monitor commands and gating", () => {
  it("parses watch commands and keeps capitals", () => {
    expect(JSON.stringify(parsePhone("watch https://Shop.example.com/Phones"))).toBe('{"kind":"monitor_add","source":"web","target":"https://Shop.example.com/Phones"}');
    expect(JSON.stringify(parsePhone("monitor telegram @shop_ng1"))).toBe('{"kind":"monitor_add","source":"telegram","target":"@shop_ng1"}');
    expect(JSON.stringify(parsePhone("watch youtube @SomeChannel"))).toBe('{"kind":"monitor_add","source":"youtube","target":"@SomeChannel"}');
    expect(JSON.stringify(parsePhone("stop watching shop.example.com"))).toBe('{"kind":"monitor_remove","which":"shop.example.com"}');
    expect(parsePhone("list my watches")?.kind).toBe("monitor_list");
    expect(parsePhone("run my daily report")?.kind).toBe("monitor_run_now");
    expect(parsePhone("show the latest report")?.kind).toBe("monitor_latest_report");
  });
  it("is off by default and asks before changing the list", () => {
    expect(allowedToolsFor(["web"]).includes("monitor_add")).toBe(false);
    expect(allowedToolsFor(["monitor"]).includes("monitor_run_now")).toBe(true);
    expect(getTool("monitor_add")?.confirm).toBe("ask");
    expect(getTool("monitor_remove")?.confirm).toBe("ask");
  });
});
