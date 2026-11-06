/** Executes the browser tools. Loaded on demand by device-tools. */
import { hostOf, searchUrl } from "../shared/browser";
import { nativeBrowser, nativeWebView } from "./browser/native";
import { browser } from "./browser/controller";
import { PAUSE_CHECK_JS, clickJs, describeJs, gateAction, parseDescribed, parsePause, scrollJs, selectJs, typeJs, type ScrollDirection } from "../shared/browser-act";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const parseOk = (raw: string | null): { ok: boolean; error?: string; chose?: string; options?: string[]; y?: number; max?: number } => {
  try {
    return raw ? (JSON.parse(raw) as { ok: boolean }) : { ok: false, error: "The page did not answer in time." };
  } catch {
    return { ok: false, error: "The page gave an unreadable answer." };
  }
};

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
    case "browser_click":
    case "browser_type":
    case "browser_select":
    case "browser_scroll":
    case "browser_back":
      return runAct(name, a, confirm);
    default:
      return fail("Unknown browser action.");
  }
}

/** After an action: let the page settle, then check whether a person is needed (sign-in or human check). */
async function settle(tabId: string): Promise<{ needsUser: string | null }> {
  await sleep(700);
  await browser.waitForLoad(tabId, 8000);
  await sleep(300);
  const p = parsePause(await browser.evaluate(tabId, PAUSE_CHECK_JS, 4000));
  if (p.human) return { needsUser: "This page asks for a human check (CAPTCHA). Please complete it in the browser, then tell Diablo to continue." };
  if (p.login) return { needsUser: "This page needs you to sign in. Please sign in yourself in the browser, then tell Diablo to continue." };
  return { needsUser: null };
}

async function runAct(name: string, a: Args, confirm: Confirm): Promise<BrowserOutcome> {
  const s = browser.get();
  const tab = s.tabs.find((t) => t.id === s.activeId);
  if (!tab) return fail("No page is open in the browser.");
  const spent = browser.spendAction();
  if (!spent.ok) return fail(spent.error);
  const checkpoint = spent.checkpoint ? { checkpoint: "Ten more steps are done. If the task is not nearly finished, give the user a one-line progress update." } : {};
  browser.show();
  await browser.waitForLoad(tab.id, 10000);

  if (name === "browser_back") {
    const action = String(a.action ?? "back");
    browser.sendCommand(tab.id, action === "forward" ? "forward" : action === "reload" ? "reload" : "back");
    const st = await settle(tab.id);
    return { ok: true, summary: action === "reload" ? "Reloaded the page" : action === "forward" ? "Went forward" : "Went back", result: { done: true, needs_user: st.needsUser, ...checkpoint, note: "Call browser_read to see the page." } };
  }
  if (name === "browser_scroll") {
    const dir = String(a.direction ?? "down") as ScrollDirection;
    const r = parseOk(await browser.evaluate(tab.id, scrollJs(["up", "down", "top", "bottom"].includes(dir) ? dir : "down")));
    return r.ok ? { ok: true, summary: `Scrolled ${dir}`, result: { done: true, ...checkpoint, note: "Call browser_read to see what is visible now." } } : fail(r.error ?? "Could not scroll.");
  }

  const id = Math.floor(Number(a.id));
  if (!Number.isFinite(id) || id < 1) return fail("Give the element number from browser_read.");
  const d = parseDescribed(await browser.evaluate(tab.id, describeJs(id)));
  if (!d?.found) return fail("That element is not on the page any more. Call browser_read again and use the new numbers.");

  const kind = name === "browser_click" ? "click" : name === "browser_type" ? "type" : "select";
  const submit = name === "browser_type" && a.submit === true;
  const gate = gateAction(kind, d, { submit, pageUrl: tab.url });
  if (gate.level === "block") {
    browser.notify(gate.message);
    return { ok: false, error: gate.message, summary: "Waiting for you in the browser", result: { needs_user: gate.message } };
  }
  if (gate.level === "ask") {
    if (!(await confirm(gate.message))) return fail("The user did not allow that action. Do not try it again; ask what they want instead.");
  }

  const label = (d.text || d.label || d.name || "the control").slice(0, 40);
  if (name === "browser_click") {
    const r = parseOk(await browser.evaluate(tab.id, clickJs(id)));
    if (!r.ok) return fail(r.error ?? "Could not press that.");
    const st = await settle(tab.id);
    if (st.needsUser) browser.notify(st.needsUser);
    return { ok: true, summary: `Pressed “${label}”`, result: { clicked: true, needs_user: st.needsUser, ...checkpoint, note: "The page may have changed. Call browser_read before the next action." } };
  }
  if (name === "browser_type") {
    const r = parseOk(await browser.evaluate(tab.id, typeJs(id, String(a.text ?? "").slice(0, 500), submit)));
    if (!r.ok) return fail(r.error ?? "Could not type there.");
    const st = submit ? await settle(tab.id) : { needsUser: null };
    if (st.needsUser) browser.notify(st.needsUser);
    return { ok: true, summary: `Typed into “${label}”${submit ? " and submitted" : ""}`, result: { typed: true, needs_user: st.needsUser, ...checkpoint, note: submit ? "The page may have changed. Call browser_read." : "Typed. Press the button or call browser_type with submit true when done." } };
  }
  const r = parseOk(await browser.evaluate(tab.id, selectJs(id, String(a.value ?? ""))));
  if (!r.ok) return fail(`${r.error ?? "Could not choose that."}${r.options ? ` Options: ${r.options.join(", ")}` : ""}`);
  return { ok: true, summary: `Chose “${r.chose}”`, result: { chose: r.chose, ...checkpoint } };
}
