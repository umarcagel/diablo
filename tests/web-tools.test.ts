import { describe, expect, it } from "vitest";
import { htmlToText, isSafePublicUrl, parseDuckDuckGo, runWebTool } from "../server/agent/web-tools";
import { recordActivity, loadActivity } from "../lib/activity";
import { allowedToolsFor } from "../shared/skills";

const res = (body: string, type = "text/html", status = 200) =>
  ({ ok: status < 400, status, headers: { get: () => type }, text: async () => body, json: async () => JSON.parse(body) }) as unknown as Response;

describe("web tools", () => {
  it("only allows public https addresses", () => {
    expect(isSafePublicUrl("https://example.com/a")).toBeTruthy();
    expect(isSafePublicUrl("http://example.com")).toBeNull();
    expect(isSafePublicUrl("https://localhost/x")).toBeNull();
    expect(isSafePublicUrl("https://192.168.1.5/")).toBeNull();
    expect(isSafePublicUrl("https://169.254.169.254/latest")).toBeNull();
    expect(isSafePublicUrl("https://user:pw@example.com")).toBeNull();
    expect(isSafePublicUrl("file:///etc/passwd")).toBeNull();
  });
  it("strips html", () => {
    expect(htmlToText("<script>x()</script><p>Hello &amp; <b>world</b></p>")).toBe("Hello & world");
  });
  it("parses duckduckgo results", () => {
    const html = '<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fp&rut=1">Example <b>Title</b></a><a class="result__snippet" href="x">A snippet here</a>';
    const hits = parseDuckDuckGo(html);
    expect(hits[0].url).toBe("https://example.com/p");
    expect(hits[0].title).toBe("Example Title");
    expect(hits[0].snippet).toBe("A snippet here");
  });
  it("searches, falling back to Wikipedia, and fetches pages with untrusted notes", async () => {
    const wiki = JSON.stringify({ query: { search: [{ title: "Lagos", snippet: "A <b>city</b>" }] } });
    const fetchImpl = (async (url: string) => (String(url).includes("duckduckgo") ? res("<html></html>") : res(wiki, "application/json"))) as unknown as typeof fetch;
    const r = await runWebTool("web_search", { query: "lagos" }, { fetchImpl });
    expect(r.ok).toBe(true);
    expect((r.result as any).source).toBe("Wikipedia");
    expect(String((r.result as any).note)).toContain("untrusted");
    const page = await runWebTool("web_fetch", { url: "https://example.com" }, { fetchImpl: (async () => res("<p>Hi there</p>")) as unknown as typeof fetch });
    expect(String((page.result as any).text).includes("Hi there") && String((page.result as any).text).startsWith("<<<PAGE CONTENT")).toBe(true);
    const bad = await runWebTool("web_fetch", { url: "http://10.0.0.1" }, { fetchImpl });
    expect(bad.ok).toBe(false);
    const notText = await runWebTool("web_fetch", { url: "https://example.com/a.zip" }, { fetchImpl: (async () => res("zip", "application/zip")) as unknown as typeof fetch });
    expect(notText.ok).toBe(false);
  });
  it("is only allowed through the web skill", () => {
    expect(allowedToolsFor([]).includes("web_search")).toBe(false);
    expect(allowedToolsFor(["web"]).includes("web_fetch")).toBe(true);
  });
  it("records activity", async () => {
    const m = new Map<string, string>();
    const kv = { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v), removeItem: async (k: string) => void m.delete(k) };
    await recordActivity(kv, [{ tool: "web_search", where: "server", ok: true, summary: "Searched" }]);
    expect((await loadActivity(kv))[0].summary).toBe("Searched");
  });
});
