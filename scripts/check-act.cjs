// Runs the click / type / select / scroll scripts and the safety gate in headless Chromium against a sample form. Skips when Playwright is missing.
const path = require("path");
let chromium;
try { ({ chromium } = require("playwright")); } catch { console.log("playwright not installed: skipped"); process.exit(0); }
require("tsx/cjs");
const { SNAPSHOT_JS } = require("../shared/browser-js.ts");
const A = require("../shared/browser-act.ts");
const fail = (m) => { console.error("FAIL: " + m); process.exit(1); };
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto("file://" + path.join(__dirname, "../tests/fixtures/form.html"));
  const snap = JSON.parse(await p.evaluate(SNAPSHOT_JS));
  const btn = (t) => (snap.buttons.find((x) => x.text === t) || fail("no button " + t)).id;
  const inp = (l) => (snap.inputs.find((x) => x.label === l) || fail("no input " + l)).id;
  const gate = async (kind, id, o) => A.gateAction(kind, A.parseDescribed(await p.evaluate(A.describeJs(id))), o);

  // gate decisions on real elements
  if ((await gate("click", btn("Add to cart"))).level !== "none") fail("add to cart should be free");
  if ((await gate("click", btn("Place order"))).level !== "ask") fail("place order should ask");
  if ((await gate("click", btn("Delete account"))).level !== "ask") fail("delete should ask");
  if ((await gate("click", btn("Sign in"))).level !== "block") fail("sign in should be blocked");
  if ((await gate("type", inp("Password"))).level !== "block") fail("password typing should be blocked");
  if ((await gate("type", inp("Card number"))).level !== "block") fail("card typing should be blocked");
  if ((await gate("type", inp("Search"))).level !== "none") fail("plain typing should be allowed");

  // the real actions
  let r = JSON.parse(await p.evaluate(A.typeJs(inp("Search"), "solar panel", false)));
  if (!r.ok || (await p.inputValue("#q")) !== "solar panel") fail("type");
  r = JSON.parse(await p.evaluate(A.selectJs(snap.inputs.find((x) => x.name === "c").id, "blue")));
  if (!r.ok || (await p.inputValue("#c")) !== "b") fail("select");
  r = JSON.parse(await p.evaluate(A.clickJs(btn("Add to cart"))));
  if (!r.ok || (await p.getAttribute("body", "data-added")) !== "1") fail("click");
  r = JSON.parse(await p.evaluate(A.typeJs(inp("Search"), "batteries", true)));
  if (!r.ok || (await p.title()) !== "submitted:batteries") fail("submit: " + (await p.title()));
  r = JSON.parse(await p.evaluate(A.typeJs(inp("Password"), "x", false)));
  if (r.ok || (await p.inputValue("input[type=password]")) !== "") fail("password must never be typed");
  r = JSON.parse(await p.evaluate(A.scrollJs("down")));
  if (!r.ok || r.y <= 0) fail("scroll");
  const pause = A.parsePause(await p.evaluate(A.PAUSE_CHECK_JS));
  if (!pause.login || pause.human) fail("pause check");
  // search results: ads skipped, redirect wrapper removed
  await p.goto("file://" + path.join(__dirname, "../tests/fixtures/results.html"));
  const res = A.parseResults(await p.evaluate(A.RESULTS_JS));
  if (res.length !== 2) fail("results count " + res.length);
  if (!res[0].href.startsWith("https://www.jumia.com.ng/")) fail("first result is not the first organic one: " + res[0].href);
  if (res[1].href !== "https://konga.com/inverters") fail("redirect not unwrapped: " + res[1].href);
  console.log("act ok: gate, type, select, click, submit, scroll, pause, search results");
  await b.close();
})();
