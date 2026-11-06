/** Executes the browser tools. Loaded on demand by device-tools. */
import { hostOf, searchUrl } from "../shared/browser";
import { nativeBrowser, nativeWebView } from "./browser/native";
import { browser } from "./browser/controller";
import { PAUSE_CHECK_JS, RESULTS_JS, clickJs, describeJs, gateAction, parseDescribed, parsePause, parseResults, sameItem, scrollJs, selectJs, typeJs, type Described, type ScrollDirection } from "../shared/browser-act";

const STOPPED = "The user pressed Stop. Do nothing more in the browser; reply with one short sentence saying you stopped.";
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
  // Pressing Stop blocks every browser tool, not only the actions, so Diablo cannot reopen or reload pages afterwards.
  if (browser.isStopped()) return fail(STOPPED);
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
    case "browser_open_result":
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

/** Finds the element Diablo meant. If the page moved its numbers, it reads again and matches by text. */
async function resolveElement(tabId: string, id: number): Promise<{ id: number; d: Described } | { error: string }> {
  const stored = browser.recall(id);
  const d = parseDescribed(await browser.evaluate(tabId, describeJs(id)));
  if (d?.found && sameItem(stored, d)) return { id, d };
  if (stored) {
    const again = await browser.readActive();
    if (again.ok) {
      const nid = browser.findItem(stored);
      if (nid != null) {
        const d2 = parseDescribed(await browser.evaluate(tabId, describeJs(nid)));
        if (d2?.found) return { id: nid, d: d2 };
      }
    }
  }
  return { error: "The page changed and that item is gone. Call browser_read and choose again from the new page." };
}

async function runAct(name: string, a: Args, confirm: Confirm): Promise<BrowserOutcome> {
  const s = browser.get();
  const tab = s.tabs.find((t) => t.id === s.activeId);
  if (!tab) return fail("No page is open in the browser.");
  const ok = browser.allowed();
  if (!ok.ok) return fail(ok.error);
  browser.show();
  await browser.waitForLoad(tab.id, 10000);
  if (browser.isStopped()) return fail(STOPPED);

  const sig = `${name}:${a.id ?? a.n ?? a.direction ?? a.action ?? ""}:${String(a.text ?? a.value ?? "").slice(0, 30)}`;
  // A step is only used when something really happened. The guard stops loops of failures and repeats.
  const done = (o: BrowserOutcome): BrowserOutcome => {
    const checkpoint = o.ok && browser.countAction() ? { checkpoint: "Ten more steps are done. If the task is not nearly finished, give the user a one-line progress update." } : {};
    const stop = browser.noteOutcome(sig, o.ok);
    if (stop) browser.notify("Diablo stopped because it was going in circles.");
    if (!o.ok) return stop ? { ...o, error: `${o.error ?? "Failed."} ${stop}` } : o;
    return { ...o, result: { ...(o.result as object), ...checkpoint, ...(stop ? { stop_now: stop } : {}) } };
  };

  if (name === "browser_open_result") {
    const n = Math.min(10, Math.max(1, Math.floor(Number(a.n ?? 1)) || 1));
    const list = parseResults(await browser.evaluate(tab.id, RESULTS_JS));
    if (!list.length) return done(fail("No search results were found on this page. Use browser_search first, or browser_read and press a link."));
    const pick = list[n - 1];
    if (!pick) return done(fail(`Only ${list.length} results were found on this page.`));
    const r = browser.open(pick.href, { newTab: false });
    if (!r) return done(fail("That result can't be opened in the browser."));
    const loaded = await browser.waitForLoad(r.tabId, 20000);
    return done({ ok: true, summary: `Opened result ${n} (${hostOf(pick.href)})`, result: { opened: pick.text, address: pick.href, loaded, note: loaded ? "Call browser_read to read it." : "Still loading. Call browser_read in a moment." } });
  }

  if (name === "browser_back") {
    const action = String(a.action ?? "back");
    browser.sendCommand(tab.id, action === "forward" ? "forward" : action === "reload" ? "reload" : "back");
    const st = await settle(tab.id);
    return done({ ok: true, summary: action === "reload" ? "Reloaded the page" : action === "forward" ? "Went forward" : "Went back", result: { done: true, needs_user: st.needsUser, note: "Call browser_read to see the page." } });
  }
  if (name === "browser_scroll") {
    const dir = String(a.direction ?? "down") as ScrollDirection;
    const r = parseOk(await browser.evaluate(tab.id, scrollJs(["up", "down", "top", "bottom"].includes(dir) ? dir : "down")));
    return done(r.ok ? { ok: true, summary: `Scrolled ${dir}`, result: { done: true, note: "Call browser_read to see what is visible now." } } : fail(r.error ?? "Could not scroll."));
  }

  const wanted = Math.floor(Number(a.id));
  if (!Number.isFinite(wanted) || wanted < 1) return done(fail("Give the element number from browser_read."));
  const found = await resolveElement(tab.id, wanted);
  if ("error" in found) return done(fail(found.error));
  const { id, d } = found;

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
  if (browser.isStopped()) return fail(STOPPED);

  const label = (d.text || d.label || d.name || "the control").slice(0, 40);
  if (name === "browser_click") {
    const r = parseOk(await browser.evaluate(tab.id, clickJs(id)));
    if (!r.ok) return done(fail(r.error ?? "Could not press that."));
    const st = await settle(tab.id);
    if (st.needsUser) browser.notify(st.needsUser);
    return done({ ok: true, summary: `Pressed “${label}”`, result: { clicked: true, needs_user: st.needsUser, note: "The page may have changed. Call browser_read before the next action." } });
  }
  if (name === "browser_type") {
    const r = parseOk(await browser.evaluate(tab.id, typeJs(id, String(a.text ?? "").slice(0, 500), submit)));
    if (!r.ok) return done(fail(r.error ?? "Could not type there."));
    const st = submit ? await settle(tab.id) : { needsUser: null };
    if (st.needsUser) browser.notify(st.needsUser);
    return done({ ok: true, summary: `Typed into “${label}”${submit ? " and submitted" : ""}`, result: { typed: true, needs_user: st.needsUser, note: submit ? "The page may have changed. Call browser_read." : "Typed. Press the button or call browser_type with submit true when done." } });
  }
  const r = parseOk(await browser.evaluate(tab.id, selectJs(id, String(a.value ?? ""))));
  if (!r.ok) return done(fail(`${r.error ?? "Could not choose that."}${r.options ? ` Options: ${r.options.join(", ")}` : ""}`));
  return done({ ok: true, summary: `Chose “${r.chose}”`, result: { chose: r.chose } });
}
