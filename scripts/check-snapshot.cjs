// Runs the page-reading script in headless Chromium against a sample shop page. Skips when Playwright is missing.
const path = require("path");
let chromium;
try { ({ chromium } = require("playwright")); } catch { console.log("playwright not installed: skipped"); process.exit(0); }
require("tsx/cjs");
const { SNAPSHOT_JS } = require("../shared/browser-js.ts");
const { formatSnapshot, parseSnapshot } = require("../shared/browser.ts");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto("file://" + path.join(__dirname, "../tests/fixtures/shop.html"));
  const raw = await p.evaluate(SNAPSHOT_JS);
  const snap = parseSnapshot(raw);
  const text = formatSnapshot(snap);
  const fail = (m) => { console.error("FAIL: " + m); process.exit(1); };
  if (!snap.title.includes("Solar Shop")) fail("title");
  if (!snap.headings.includes("10kWh Lithium Battery")) fail("headings");
  if (!text.includes("₦2,100,000")) fail("price text");
  if (text.includes("invisible text") || text.includes("Hidden")) fail("hidden content leaked");
  if (text.includes("secret123")) fail("password value leaked");
  if (!snap.tables.length || snap.tables[0][1][1] !== "10kWh") fail("table");
  if (snap.links.some((l) => /^javascript:/.test(l.href))) fail("javascript link");
  if (!snap.buttons.some((x) => x.text === "Add to cart")) fail("button");
  if (!snap.inputs.some((i) => i.label === "Email") || snap.inputs.some((i) => i.type === "hidden")) fail("inputs");
  if (!snap.note || !snap.note.includes("sign-in")) fail("sign-in note");
  if (!text.startsWith("<<<PAGE CONTENT") || !text.endsWith("<<<END PAGE CONTENT>>>")) fail("markers");
  console.log("snapshot ok:", snap.links.length, "links,", snap.buttons.length, "buttons,", snap.inputs.length, "inputs");
  await b.close();
})();
