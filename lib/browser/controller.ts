/**
 * The browser driver: one place that owns the tabs and talks to whichever view is on screen.
 * The panel registers itself here; tools (voice, AI) call these functions. Swapping the engine later only touches this layer.
 */
import { MAX_TABS, formatSnapshot, hostOf, normalizeTarget, parseSnapshot } from "../../shared/browser";
import { SNAPSHOT_JS } from "../../shared/browser-js";
import { newBudget, spend, type Budget } from "../../shared/browser-act";

export type Tab = { id: string; url: string; title: string; loading: boolean; canGoBack: boolean; canGoForward: boolean; /** what to load next (set by open / navigate) */ target: string; };
export type BrowserState = {
  visible: boolean;
  tabs: Tab[];
  activeId: string | null;
  command: { tabId: string; json: string } | null;
  /** A task Diablo is running in the browser (null when idle). */
  task: { used: number; cap: number } | null;
  /** A short message for the user, shown on the browser screen. */
  notice: { text: string; n: number } | null;
};

type Listener = () => void;
let state: BrowserState = { visible: false, tabs: [], activeId: null, command: null, task: null, notice: null };
let budget: Budget | null = null;
const listeners = new Set<Listener>();
const pending = new Map<string, { resolve: (v: string) => void; timer: ReturnType<typeof setTimeout> }>();
const loadWaiters = new Map<string, Array<() => void>>();
let counter = 0;

const emit = () => listeners.forEach((l) => l());
const set = (patch: Partial<BrowserState>) => {
  state = { ...state, ...patch };
  emit();
};
const nextId = (p: string) => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

export const browser = {
  subscribe(l: Listener): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  get(): BrowserState {
    return state;
  },

  /** Starts counting actions for one request. The cap is the most actions Diablo may take before it must stop and ask. */
  beginTask(cap: number) {
    budget = newBudget(cap);
    set({ task: { used: 0, cap: budget.cap } });
  },
  endTask() {
    budget = null;
    set({ task: null });
  },
  /** The user pressed Stop: no further actions run in this task. */
  stopTask() {
    if (budget) budget.stopped = true;
    set({ task: null });
  },
  /** Called before every action. */
  spendAction() {
    if (!budget) budget = newBudget(40);
    const r = spend(budget);
    if (r.ok) set({ task: { used: budget.used, cap: budget.cap } });
    return r;
  },
  /** Tells the user something on the browser screen and brings it forward. */
  notify(text: string) {
    set({ visible: true, notice: { text, n: (state.notice?.n ?? 0) + 1 } });
  },

  show() {
    set({ visible: true });
  },
  hide() {
    set({ visible: false });
  },

  /** Opens an address (or search) in the current tab, or a new one. Returns the tab id, or null when it is not allowed. */
  open(input: string, opts: { newTab?: boolean } = {}): { tabId: string; url: string; isSearch: boolean } | null {
    const t = normalizeTarget(input);
    if (!t) return null;
    const active = state.tabs.find((x) => x.id === state.activeId);
    if (opts.newTab || !active) {
      if (state.tabs.length >= MAX_TABS) {
        // reuse the active tab rather than piling up tabs on a small phone
        if (active) return browser.navigate(active.id, t.url, t.isSearch);
        return null;
      }
      const tab: Tab = { id: nextId("t"), url: t.url, title: hostOf(t.url), loading: true, canGoBack: false, canGoForward: false, target: t.url };
      set({ tabs: [...state.tabs, tab], activeId: tab.id, visible: true });
      return { tabId: tab.id, url: t.url, isSearch: t.isSearch };
    }
    return browser.navigate(active.id, t.url, t.isSearch);
  },

  navigate(tabId: string, url: string, isSearch = false) {
    set({ tabs: state.tabs.map((x) => (x.id === tabId ? { ...x, target: url, loading: true } : x)), activeId: tabId, visible: true });
    return { tabId, url, isSearch };
  },

  switchTo(tabId: string) {
    if (state.tabs.some((x) => x.id === tabId)) set({ activeId: tabId });
  },

  close(tabId: string) {
    const tabs = state.tabs.filter((x) => x.id !== tabId);
    const activeId = state.activeId === tabId ? (tabs[tabs.length - 1]?.id ?? null) : state.activeId;
    set({ tabs, activeId, visible: tabs.length ? state.visible : false });
  },

  closeAll() {
    set({ tabs: [], activeId: null, visible: false });
  },

  /** Called by the panel when the view reports changes. */
  update(tabId: string, patch: Partial<Tab>) {
    set({ tabs: state.tabs.map((x) => (x.id === tabId ? { ...x, ...patch } : x)) });
    if (patch.loading === false) {
      const w = loadWaiters.get(tabId);
      if (w) {
        loadWaiters.delete(tabId);
        w.forEach((f) => f());
      }
    }
  },

  /** Resolves when the tab finishes loading, or after the timeout. */
  waitForLoad(tabId: string, timeoutMs = 20000): Promise<boolean> {
    const tab = state.tabs.find((x) => x.id === tabId);
    if (tab && !tab.loading) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), timeoutMs);
      const list = loadWaiters.get(tabId) ?? [];
      list.push(() => {
        clearTimeout(timer);
        resolve(true);
      });
      loadWaiters.set(tabId, list);
    });
  },

  sendCommand(tabId: string, type: "back" | "forward" | "reload" | "stop") {
    set({ command: { tabId, json: JSON.stringify({ id: nextId("c"), type }) } });
  },

  /** Runs JavaScript in a tab and returns what it returned (as text), or null on timeout. */
  evaluate(tabId: string, js: string, timeoutMs = 8000): Promise<string | null> {
    const id = nextId("e");
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        resolve(null);
      }, timeoutMs);
      pending.set(id, { resolve: (v) => resolve(v), timer });
      set({ command: { tabId, json: JSON.stringify({ id, type: "eval", js }) } });
    });
  },

  /** The panel calls this when the view returns a result. */
  deliver(id: string, value: string) {
    const p = pending.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    pending.delete(id);
    p.resolve(value);
  },

  /** Reads the active tab into text for the AI (page content is marked as untrusted). */
  async readActive(): Promise<{ ok: true; text: string; url: string } | { ok: false; error: string }> {
    const tab = state.tabs.find((x) => x.id === state.activeId);
    if (!tab) return { ok: false, error: "No page is open in the browser." };
    await browser.waitForLoad(tab.id, 15000);
    const raw = await browser.evaluate(tab.id, SNAPSHOT_JS);
    if (raw == null) return { ok: false, error: "The page did not answer in time. Is the browser still open?" };
    const snap = parseSnapshot(raw);
    if (!snap) return { ok: false, error: "The page could not be read." };
    return { ok: true, text: formatSnapshot(snap), url: snap.url };
  },
};
