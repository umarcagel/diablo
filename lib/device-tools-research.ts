import { browser } from "./browser/controller";
import { researchStore } from "./research/store";
import { PAUSE_CHECK_JS, RESULTS_JS, parsePause, parseResults } from "../shared/browser-act";
import { hostOf } from "../shared/browser";
import { EXTRACT_JS } from "../shared/research-js";
import { formatTable, parseExtract, wrapUntrusted, type Offer } from "../shared/research";

type Args = Record<string, string | number | boolean>;
export type ResearchOutcome = { ok: boolean; summary: string; result?: Record<string, unknown>; error?: string };
const fail = (e: string): ResearchOutcome => ({ ok: false, error: e, summary: e });
const STOPPED = "The user pressed Stop. Do nothing more in the browser; reply with one short sentence saying you stopped.";
const NOTE = "Report prices only as shown here, name the seller and the time they were read, and say that prices can change. Never invent a price.";

async function extractActive(tabId: string): Promise<{ offers: Offer[]; title: string; url: string } | null> {
  const raw = await browser.evaluate(tabId, EXTRACT_JS, 8000);
  const parsed = parseExtract(raw, new Date().toISOString());
  return parsed ? { offers: parsed.offers, title: parsed.page.title, url: parsed.page.url } : null;
}

export async function runResearchTool(name: string, a: Args): Promise<ResearchOutcome> {
  if (browser.isStopped()) return fail(STOPPED);

  if (name === "research_table") {
    const all = researchStore.get();
    const limit = Math.min(30, Math.max(3, Math.floor(Number(a.limit ?? 12)) || 12));
    return { ok: true, summary: `Results table (${all.length})`, result: { count: all.length, table: wrapUntrusted(formatTable(all, { limit })), note: NOTE } };
  }
  if (name === "research_clear") {
    researchStore.clear();
    return { ok: true, summary: "Cleared the collected results", result: { cleared: true } };
  }

  const s = browser.get();
  const tab = s.tabs.find((t) => t.id === s.activeId);
  if (!tab) return fail("No page is open in the browser.");

  if (name === "research_extract") {
    const gate = browser.allowed();
    if (!gate.ok) return fail(gate.error);
    browser.show();
    await browser.waitForLoad(tab.id, 15000);
    const r = await extractActive(tab.id);
    if (!r) return fail("The page could not be read for prices.");
    const added = researchStore.add(r.offers);
    browser.countAction();
    return {
      ok: true,
      summary: r.offers.length ? `Found ${r.offers.length} price${r.offers.length === 1 ? "" : "s"} on ${hostOf(r.url)}` : `No prices found on ${hostOf(r.url)}`,
      result: { found: r.offers.length, new: added, table: wrapUntrusted(formatTable(r.offers, { limit: 10 })), note: r.offers.length ? NOTE : "No prices were found. Try browser_read to see the page, or another site." },
    };
  }

  if (name === "research_sweep") {
    const count = Math.min(8, Math.max(1, Math.floor(Number(a.count ?? 4)) || 4));
    const mode = a.mode === "read" ? "read" : "prices";
    const first = browser.allowed();
    if (!first.ok) return fail(first.error);
    browser.show();
    await browser.waitForLoad(tab.id, 15000);
    const targets = parseResults(await browser.evaluate(tab.id, RESULTS_JS)).slice(0, count);
    if (!targets.length) return fail("There is no search results page open. Use browser_search first, then research_sweep.");

    const visited: Record<string, unknown>[] = [];
    const collected: Offer[] = [];
    let stoppedEarly: string | null = null;
    for (let i = 0; i < targets.length; i++) {
      if (browser.isStopped()) {
        stoppedEarly = "stopped by the user";
        break;
      }
      const gate = browser.allowed();
      if (!gate.ok) {
        stoppedEarly = "step limit reached";
        break;
      }
      const t = targets[i];
      const opened = browser.open(t.href, { newTab: false });
      if (!opened) {
        visited.push({ n: i + 1, site: hostOf(t.href), note: "could not be opened" });
        continue;
      }
      browser.countAction();
      const loaded = await browser.waitForLoad(opened.tabId, 20000);
      if (browser.isStopped()) {
        stoppedEarly = "stopped by the user";
        break;
      }
      if (!loaded) {
        visited.push({ n: i + 1, site: hostOf(t.href), note: "did not finish loading in time" });
        continue;
      }
      await new Promise<void>((r) => setTimeout(r, 600));
      const pause = parsePause(await browser.evaluate(opened.tabId, PAUSE_CHECK_JS, 4000));
      if (pause.human) {
        browser.notify(`${hostOf(t.href)} asks for a human check, so Diablo skipped it.`);
        visited.push({ n: i + 1, site: hostOf(t.href), note: "asks for a human check (CAPTCHA), skipped" });
        continue;
      }
      if (mode === "read") {
        const r = await browser.readActive(2200);
        visited.push(r.ok ? { n: i + 1, site: hostOf(t.href), page: r.text } : { n: i + 1, site: hostOf(t.href), note: "could not be read" });
        continue;
      }
      const r = await extractActive(opened.tabId);
      if (!r) {
        visited.push({ n: i + 1, site: hostOf(t.href), note: "could not be read for prices" });
        continue;
      }
      collected.push(...r.offers);
      researchStore.add(r.offers);
      const priced = r.offers.filter((o) => o.price != null).length;
      visited.push({ n: i + 1, site: hostOf(t.href), page: r.title.slice(0, 80), prices_found: priced });
    }
    const body = mode === "read" ? { sites: wrapUntrusted(JSON.stringify(visited)) } : { sites: visited, table: wrapUntrusted(formatTable(collected.length ? collected : researchStore.get(), { limit: 12 })) };
    return {
      ok: true,
      summary: `Checked ${visited.length} site${visited.length === 1 ? "" : "s"}${stoppedEarly ? ` (${stoppedEarly})` : ""}`,
      result: { mode, ...body, stopped: stoppedEarly, note: `${NOTE} Name each site you used so the user can check.` },
    };
  }
  return fail("Unknown research action.");
}
