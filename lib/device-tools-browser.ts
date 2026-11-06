/** Executes the browser tools. Loaded on demand by device-tools. */
import { hostOf, searchUrl } from "../shared/browser";
import { nativeBrowser, nativeWebView } from "./browser/native";
import { browser } from "./browser/controller";

export type BrowserOutcome = { ok: boolean; summary: string; result?: Record<string, unknown>; error?: string };
type Args = Record<string, string | number | boolean>;
type Confirm = (message: string) => Promise<boolean>;

const fail = (e: string): BrowserOutcome => ({ ok: false, error: e, summary: e });

export async function runBrowserTool(name: string, a: Args, confirm: Confirm): Promise<BrowserOutcome> {
  if (!nativeWebView()) return fail("This version of Diablo AI has no browser view. Please install the newest version.");
  switch (name) {
    case "browser_open":
    case "browser_search": {
      const searching = name === "browser_search";
      const input = searching ? searchUrl(String(a.query)) : String(a.url);
      const r = browser.open(input, { newTab: a.new_tab === true });
      if (!r) return fail("That address can't be opened in the browser. Only normal web addresses (https) are allowed.");
      const loaded = await browser.waitForLoad(r.tabId, 20000);
      return {
        ok: true,
        summary: searching || r.isSearch ? "Searching in the browser" : `Opened ${hostOf(r.url)}`,
        result: { tab: r.tabId, address: r.url, loaded, note: loaded ? "The page is open. Call browser_read to read it." : "The page is still loading. Call browser_read in a moment." },
      };
    }
    case "browser_read": {
      browser.show();
      const r = await browser.readActive();
      return r.ok ? { ok: true, summary: `Read ${hostOf(r.url)}`, result: { text: r.text } } : fail(r.error);
    }
    case "browser_tabs": {
      const s = browser.get();
      const action = String(a.action ?? "list");
      if (action === "close_all") {
        browser.closeAll();
        return { ok: true, summary: "Closed all tabs", result: { closed: true } };
      }
      if (action === "close") {
        const n = Number(a.number ?? 0);
        const tab = n >= 1 ? s.tabs[n - 1] : s.tabs.find((t) => t.id === s.activeId);
        if (!tab) return fail("There is no such tab.");
        browser.close(tab.id);
        return { ok: true, summary: `Closed ${hostOf(tab.url)}`, result: { closed: true } };
      }
      if (action === "switch") {
        const tab = s.tabs[Number(a.number ?? 0) - 1];
        if (!tab) return fail("There is no such tab.");
        browser.switchTo(tab.id);
        return { ok: true, summary: `Switched to ${hostOf(tab.url)}`, result: { switched: true } };
      }
      const text = s.tabs.length ? s.tabs.map((t, i) => `${i + 1}. ${t.title || hostOf(t.url)} (${hostOf(t.url)})${t.id === s.activeId ? " - current" : ""}`).join("\n") : "No tabs are open.";
      return { ok: true, summary: `${s.tabs.length} tab${s.tabs.length === 1 ? "" : "s"} open`, result: { text } };
    }
    case "browser_close": {
      browser.hide();
      return { ok: true, summary: "Browser closed (your tabs are kept)", result: { hidden: true } };
    }
    case "browser_clear_data": {
      if (!(await confirm("Clear all browsing data? This signs you out of every website and removes cookies, saved site data and the cache."))) return fail("You chose not to clear it");
      const ok = nativeBrowser()?.clearBrowsingData();
      return ok ? { ok: true, summary: "Browsing data cleared", result: { cleared: true } } : fail("This build can't clear browsing data.");
    }
    default:
      return fail("Unknown browser action.");
  }
}
