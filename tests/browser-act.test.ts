import { describe, expect, it } from "vitest";
import { BROWSER_ACT_TOOLS, BROWSER_TOOLS, CHECKPOINT_EVERY, RESULTS_JS, clampCap, gateAction, isPlainLink, newBudget, parseResults, sameItem, spend, scrollJs, typeJs, clickJs, selectJs, describeJs } from "../shared/browser-act";
import { guardCheck, newGuard } from "../shared/browser-guard";
import { getTool, validateArgs } from "../shared/agent-tools";
import { allowedToolsFor } from "../shared/skills";
import { compactBrowserReads } from "../lib/agent-client";
import { browser } from "../lib/browser/controller";

const d = (o: object) => ({ found: true, ...o });

describe("safety gate", () => {
  it("holds money, sending, deleting and security actions for approval", () => {
    expect(gateAction("click", d({ text: "Place order" })).level).toBe("ask");
    expect(gateAction("click", d({ text: "Pay now" })).level).toBe("ask");
    expect(gateAction("click", d({ text: "Delete account" })).level).toBe("ask");
    expect(gateAction("click", d({ text: "Send message" })).level).toBe("ask");
    expect(gateAction("click", d({ text: "Post" })).level).toBe("ask");
    expect(gateAction("click", d({ text: "Log out" })).level).toBe("ask");
    expect(gateAction("click", d({ text: "Change password" })).level).toBe("ask");
    expect(gateAction("click", d({ text: "Continue" }), { pageUrl: "https://shop.com/checkout/payment" }).level).toBe("ask");
    expect(gateAction("click", d({ text: "Continue", formHasCard: true })).level).toBe("ask");
  });
  it("lets harmless actions through", () => {
    expect(gateAction("click", d({ text: "Add to cart" })).level).toBe("none");
    expect(gateAction("click", d({ text: "Next page" })).level).toBe("none");
    expect(gateAction("type", d({ label: "Search", type: "text" })).level).toBe("none");
    expect(gateAction("select", d({ label: "Colour", type: "select-one" })).level).toBe("none");
  });
  it("never types passwords, card details or security codes", () => {
    expect(gateAction("type", d({ type: "password" })).level).toBe("block");
    expect(gateAction("type", d({ type: "text", autocomplete: "cc-number" })).level).toBe("block");
    expect(gateAction("type", d({ type: "text", label: "CVV" })).level).toBe("block");
    expect(gateAction("type", d({ type: "text", label: "Verification code" })).level).toBe("block");
    expect(gateAction("select", d({ type: "select-one", label: "Card expiry" })).level).toBe("block");
  });
  it("leaves sign-in to the user", () => {
    expect(gateAction("click", d({ text: "Sign in", type: "submit", formHasPassword: true })).level).toBe("block");
    expect(gateAction("click", d({ text: "Log in", formHasPassword: true })).level).toBe("block");
  });
  it("checks the submit button when typing with submit", () => {
    expect(gateAction("type", d({ type: "text", label: "Note", formSubmitText: "Send" }), { submit: true }).level).toBe("ask");
    expect(gateAction("type", d({ type: "text", label: "Search", formSubmitText: "Search" }), { submit: true }).level).toBe("none");
  });
});

describe("task budget", () => {
  it("clamps the cap and stops at it", () => {
    expect(clampCap(5)).toBe(10);
    expect(clampCap(500)).toBe(100);
    expect(clampCap("x")).toBe(40);
    const b = newBudget(10);
    for (let i = 1; i <= 10; i++) {
      const r = spend(b);
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.checkpoint).toBe(i % CHECKPOINT_EVERY === 0);
    }
    const over = spend(b);
    expect(over.ok).toBe(false);
  });
  it("stops everything when the user presses Stop, and only counts real actions", () => {
    browser.beginTask(20);
    expect(browser.allowed().ok).toBe(true);
    expect(browser.countAction()).toBe(false);
    expect(browser.get().task?.used).toBe(1);
    browser.stopTask();
    expect(browser.isStopped()).toBe(true);
    expect(browser.allowed().ok).toBe(false);
    expect(browser.get().task?.stopped).toBe(true);
    browser.endTask();
    expect(browser.isStopped()).toBe(false);
  });
  it("refuses more actions at the cap", () => {
    browser.beginTask(10);
    for (let i = 0; i < 10; i++) browser.countAction();
    expect(browser.allowed().ok).toBe(false);
    browser.endTask();
  });
});

describe("loop guard", () => {
  it("stops after three failures in a row", () => {
    const g = newGuard();
    expect(guardCheck(g, "a", false)).toBeNull();
    expect(guardCheck(g, "b", false)).toBeNull();
    expect(guardCheck(g, "c", false)).toContain("three times");
  });
  it("a success resets the failure count", () => {
    const g = newGuard();
    guardCheck(g, "a", false);
    guardCheck(g, "b", false);
    expect(guardCheck(g, "c", true)).toBeNull();
    expect(guardCheck(g, "d", false)).toBeNull();
  });
  it("stops on the same action repeated", () => {
    const g = newGuard();
    expect(guardCheck(g, "click:3", true)).toBeNull();
    expect(guardCheck(g, "click:3", true)).toBeNull();
    expect(guardCheck(g, "click:3", true)).toContain("repeating");
  });
});

describe("links are not buttons", () => {
  it("lets a long search-result title through even if it says Buy", () => {
    const title = "Buy Inverters Online in Nigeria - Best Prices | Jumia";
    expect(gateAction("click", d({ tag: "a", text: title, href: "https://www.jumia.com.ng/inverters/" })).level).toBe("none");
    expect(isPlainLink(d({ tag: "a", text: title }))).toBe(true);
  });
  it("still asks for short buy links and risky addresses", () => {
    expect(gateAction("click", d({ tag: "a", text: "Buy now", href: "https://shop.com/p/1" })).level).toBe("ask");
    expect(gateAction("click", d({ tag: "a", text: "Pay for everything in your basket now", href: "https://shop.com/checkout/pay" })).level).toBe("ask");
    expect(gateAction("click", d({ tag: "button", text: "Buy inverters online in Nigeria at the best price" })).level).toBe("ask");
  });
  it("notices when the page moved the numbers", () => {
    expect(sameItem({ text: "Add to cart" }, d({ text: "Add to cart" }))).toBe(true);
    expect(sameItem({ text: "Add to cart" }, d({ text: "Remove item" }))).toBe(false);
    expect(sameItem(undefined, d({ text: "x" }))).toBe(true);
  });
});

describe("page scripts", () => {
  it("build valid scripts and escape typed text", () => {
    const tricky = `"); alert(1); ("`;
    for (const js of [clickJs(3), typeJs(2, tricky, true), selectJs(4, "Red"), scrollJs("down"), scrollJs("top"), describeJs(1), RESULTS_JS]) expect(() => new Function(`return ${js}`)).not.toThrow();
    expect(typeJs(2, tricky, false)).toContain(JSON.stringify(tricky));
  });
});

describe("tools", () => {
  it("registers the action tools with number arguments", () => {
    for (const n of BROWSER_ACT_TOOLS) expect(getTool(n)).toBeTruthy();
    expect(validateArgs(getTool("browser_click")!, '{"id":3}').ok).toBe(true);
    expect(validateArgs(getTool("browser_click")!, '{"id":"x"}').ok).toBe(false);
    expect(validateArgs(getTool("browser_type")!, '{"id":2,"text":"hello","submit":true}').ok).toBe(true);
    expect(validateArgs(getTool("browser_scroll")!, '{"direction":"sideways"}').ok).toBe(false);
    expect(validateArgs(getTool("browser_open_result")!, '{"n":1}').ok).toBe(true);
    expect(validateArgs(getTool("browser_open_result")!, '{"n":0}').ok).toBe(false);
    expect(parseResults("nonsense")).toEqual([]);
  });
  it("are offered only with the browser skill", () => {
    expect(allowedToolsFor(["browser"])).toContain("browser_click");
    expect(allowedToolsFor(["notes"])).not.toContain("browser_click");
    for (const n of BROWSER_TOOLS) expect(allowedToolsFor(["notes"])).not.toContain(n);
  });
  it("keeps only the newest page snapshot in full", () => {
    const m = compactBrowserReads([
      { role: "tool", toolCallId: "1", name: "browser_read", content: "OLD PAGE" },
      { role: "tool", toolCallId: "2", name: "browser_click", content: "ok" },
      { role: "tool", toolCallId: "3", name: "browser_read", content: "NEW PAGE" },
    ]);
    expect((m[0] as { content: string }).content).not.toContain("OLD PAGE");
    expect((m[1] as { content: string }).content).toBe("ok");
    expect((m[2] as { content: string }).content).toBe("NEW PAGE");
  });
});
