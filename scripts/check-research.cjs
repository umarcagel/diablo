// Runs the price extraction script in headless Chromium against sample pages. Skips when Playwright is missing.
const path = require("path");
let chromium;
try { ({ chromium } = require("playwright")); } catch { console.log("playwright not installed: skipped"); process.exit(0); }
require("tsx/cjs");
const { EXTRACT_JS } = require("../shared/research-js.ts");
const R = require("../shared/research.ts");
const fail = (m) => { console.error("FAIL: " + m); process.exit(1); };
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const run = async (f) => {
    await p.goto("file://" + path.join(__dirname, "../tests/fixtures/" + f));
    const r = R.parseExtract(await p.evaluate(EXTRACT_JS), new Date().toISOString());
    if (!r) fail(f + ": unreadable");
    return r.offers;
  };
  let o = await run("research-product.html");
  if (o.length !== 1 || o[0].price !== 1250000 || o[0].currency !== "NGN" || o[0].seller !== "Solar Hub" || o[0].availability !== "in_stock" || o[0].source !== "structured") fail("product: " + JSON.stringify(o));
  o = await run("research-list.html");
  const prices = o.map((x) => x.price).sort((a, c) => a - c);
  if (o.length !== 3 || prices.join() !== "640000,780000,1320000") fail("list: " + JSON.stringify(o.map((x) => [x.title, x.price])));
  if (o.some((x) => x.source !== "listing")) fail("list source");
  if (!o.find((x) => x.title.startsWith("Mercury") && x.price === 1320000)) fail("old price taken instead of current");
  if (!o[0].url.endsWith("/p/1")) fail("card link: " + o[0].url);
  o = await run("research-plain.html");
  if (o.length !== 1 || o[0].price !== 349.99 || o[0].currency !== "USD") fail("plain: " + JSON.stringify(o));
  console.log("research ok: structured, listing cards (old prices skipped), plain page");
  await b.close();
})();
