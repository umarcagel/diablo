import { describe, expect, it } from "vitest";
import { PROVIDERS, orderProviders, sttProviders } from "../shared/providers";
import { toToolDefinitions } from "../shared/agent-tools";
import { chatWithFailover, clearCooldowns, isCoolingDown } from "../lib/failover";
import { transcribeWithFailover } from "../lib/stt";

type Reply = { status?: number; body?: any; headers?: Record<string, string> } | "throw";
function router(map: Record<string, Reply[]>) {
  const calls: Array<{ url: string; body: any }> = [];
  const fn = (async (url: any, init: any) => {
    const host = new URL(String(url)).hostname;
    let body: any = init.body;
    try { body = typeof body === "string" ? JSON.parse(body) : "form"; } catch { body = "form"; }
    calls.push({ url: String(url), body });
    const r = map[host]?.shift();
    if (!r || r === "throw") throw new Error("network");
    const status = r.status ?? 200;
    return { ok: status < 400, status, headers: { get: (k: string) => r.headers?.[k] ?? null }, json: async () => r.body, text: async () => JSON.stringify(r.body ?? {}) } as any;
  }) as typeof fetch;
  return { fn, calls };
}
const gem = (text: string) => ({ body: { candidates: [{ content: { parts: [{ text }] } }] } });
const chat = (text: string) => ({ body: { model: "m", choices: [{ message: { content: text } }] } });
const msgs = [{ role: "user" as const, content: "hi" }];
const rt = (id: any) => ({ id, apiKey: "k-" + id });
const noSleep = async () => {};

describe("provider ordering", () => {
  it("puts the default first, then the fixed order, and only configured ones", () => {
    expect(orderProviders(["openrouter", "gemini", "groq", "mistral"], "groq")).toEqual(["groq", "openrouter", "gemini", "mistral"]);
    expect(orderProviders(["gemini", "mistral"], "groq")).toEqual(["gemini", "mistral"]);
  });
  it("moves cooling-down providers to the back but keeps them available", () => {
    expect(orderProviders(["openrouter", "gemini"], "openrouter", (id) => id === "openrouter")).toEqual(["gemini", "openrouter"]);
    expect(orderProviders(["gemini"], "gemini", () => true)).toEqual(["gemini"]);
  });
  it("knows which providers can transcribe", () => {
    expect(sttProviders(["gemini", "groq", "openrouter", "mistral"])).toEqual(["groq", "openrouter", "mistral"]);
  });
  it("uses simplified tool schemas for non-OpenRouter providers", () => {
    const simple = JSON.stringify(toToolDefinitions(undefined, { simple: true }));
    expect(simple.includes("additionalProperties")).toBe(false);
    expect(simple.includes("maxLength")).toBe(false);
    expect(JSON.stringify(toToolDefinitions()).includes("additionalProperties")).toBe(true);
  });
});

describe("chat failover", () => {
  it("uses the default provider with its own endpoint and model", async () => {
    clearCooldowns();
    const f = router({ "api.groq.com": [chat("from groq")] });
    const r = await chatWithFailover({ messages: msgs }, { providers: [rt("openrouter"), rt("groq")], defaultId: "groq", autoSwitch: true, fetchImpl: f.fn, sleep: noSleep });
    expect(r.provider).toBe("groq");
    expect(f.calls[0].url).toBe(PROVIDERS.groq.chatUrl);
    expect(f.calls[0].body.model).toBe("openai/gpt-oss-120b");
    expect(f.calls[0].body.provider).toBeUndefined();
    expect(JSON.stringify(f.calls[0].body.tools).includes("additionalProperties")).toBe(false);
  });

  it("falls back to another Groq model when the first no longer exists, and ignores a retired saved model", async () => {
    clearCooldowns();
    const f = router({
      "api.groq.com": [
        { status: 404, body: { error: { message: "The model `openai/gpt-oss-120b` does not exist or you do not have access to it." } } },
        chat("from fallback"),
      ],
    });
    const r = await chatWithFailover({ messages: msgs }, { providers: [{ id: "groq", apiKey: "k", model: "llama-3.3-70b-versatile" }], defaultId: "groq", autoSwitch: true, fetchImpl: f.fn, sleep: noSleep });
    expect(r.provider).toBe("groq");
    expect(f.calls[0].body.model).toBe("openai/gpt-oss-120b");
    expect(f.calls[1].body.model).toBe("openai/gpt-oss-20b");
  });

  it("switches to the next provider on a rate limit and remembers to avoid the first", async () => {
    clearCooldowns();
    const f = router({
      "openrouter.ai": [{ status: 429, body: { error: { message: "free limit" } }, headers: { "retry-after": "30" } }],
      "generativelanguage.googleapis.com": [gem("from gemini")],
    });
    const switches: string[] = [];
    const r = await chatWithFailover({ messages: msgs }, { providers: [rt("openrouter"), rt("gemini")], defaultId: "openrouter", autoSwitch: true, fetchImpl: f.fn, sleep: noSleep, onSwitch: (s) => switches.push(`${s.from}>${s.to}: ${s.reason}`) });
    expect(r.provider).toBe("gemini");
    expect(switches).toEqual(["openrouter>gemini: OpenRouter hit its rate limit"]);
    expect(f.calls.length).toBe(2); // 429 is not retried in place
    expect(isCoolingDown("openrouter")).toBe(true);

    // Next request goes straight to Gemini.
    const f2 = router({ "generativelanguage.googleapis.com": [gem("again")] });
    const r2 = await chatWithFailover({ messages: msgs }, { providers: [rt("openrouter"), rt("gemini")], defaultId: "openrouter", autoSwitch: true, fetchImpl: f2.fn, sleep: noSleep });
    expect(r2.provider).toBe("gemini");
    expect(f2.calls.length).toBe(1);
  });

  it("switches on bad keys, quota, outages and bad model names", async () => {
    clearCooldowns();
    const f = router({
      "openrouter.ai": [{ status: 401, body: {} }],
      "generativelanguage.googleapis.com": [{ status: 402, body: {} }],
      "api.groq.com": [{ status: 404, body: { error: { message: "model not found" } } }],
      "api.mistral.ai": [chat("mistral to the rescue")],
    });
    const r = await chatWithFailover({ messages: msgs }, { providers: [rt("openrouter"), rt("gemini"), rt("groq"), rt("mistral")], defaultId: "openrouter", autoSwitch: true, fetchImpl: f.fn, sleep: noSleep });
    expect(r.provider).toBe("mistral");
    expect(r.switches.length).toBe(3);
  });

  it("does not switch when auto-switch is off, and says what to do", async () => {
    clearCooldowns();
    const f = router({ "openrouter.ai": [{ status: 429, body: {} }], "api.groq.com": [chat("never used")] });
    let message = "";
    try { await chatWithFailover({ messages: msgs }, { providers: [rt("openrouter"), rt("groq")], defaultId: "openrouter", autoSwitch: false, fetchImpl: f.fn, sleep: noSleep }); } catch (e: any) { message = e.message; }
    expect(message).toContain("OpenRouter hit its rate limit");
    expect(f.calls.length).toBe(1);
  });

  it("summarises when every provider fails", async () => {
    clearCooldowns();
    const f = router({ "openrouter.ai": [{ status: 429, body: {} }], "api.groq.com": [{ status: 401, body: {} }] });
    let message = "";
    try { await chatWithFailover({ messages: msgs }, { providers: [rt("openrouter"), rt("groq")], defaultId: "openrouter", autoSwitch: true, fetchImpl: f.fn, sleep: noSleep }); } catch (e: any) { message = e.message; }
    expect(message).toContain("OpenRouter hit its rate limit");
    expect(message).toContain("Groq rejected its API key");
  });

  it("asks for a key when none is saved", async () => {
    clearCooldowns();
    let message = "";
    try { await chatWithFailover({ messages: msgs }, { providers: [], defaultId: "openrouter", autoSwitch: true }); } catch (e: any) { message = e.message; }
    expect(message).toContain("AI providers");
  });
});

describe("speech-to-text failover", () => {
  const base = { makeFilePart: () => "FILE", readBase64: async () => "QUJD", makeForm: () => ({ append() {} }) };
  it("skips Gemini and uses the first provider that can transcribe", async () => {
    clearCooldowns();
    const f = router({ "api.groq.com": [{ body: { text: " hello world " } }] });
    const r = await transcribeWithFailover({ ...base, providers: [rt("gemini"), rt("groq")], defaultId: "gemini", autoSwitch: true, fetchImpl: f.fn });
    expect(r).toEqual({ text: "hello world", provider: "groq" });
    expect(f.calls[0].url).toBe("https://api.groq.com/openai/v1/audio/transcriptions");
  });
  it("switches from a rate-limited speech provider to the next", async () => {
    clearCooldowns();
    const f = router({ "api.groq.com": [{ status: 429, body: {} }], "api.mistral.ai": [{ body: { text: "ok" } }] });
    const seen: string[] = [];
    const r = await transcribeWithFailover({ ...base, providers: [rt("groq"), rt("mistral")], defaultId: "groq", autoSwitch: true, fetchImpl: f.fn, onSwitch: (s) => seen.push(s.reason) });
    expect(r.provider).toBe("mistral");
    expect(seen).toEqual(["Groq hit its rate limit"]);
  });
  it("uses OpenRouter's JSON route with base64 audio", async () => {
    clearCooldowns();
    const f = router({ "openrouter.ai": [{ body: { text: "hi" } }] });
    await transcribeWithFailover({ ...base, providers: [rt("openrouter")], defaultId: "openrouter", autoSwitch: true, fetchImpl: f.fn });
    expect(f.calls[0].body.input_audio).toEqual({ data: "QUJD", format: "m4a" });
  });
  it("explains when only Gemini is saved", async () => {
    clearCooldowns();
    let message = "";
    try { await transcribeWithFailover({ ...base, providers: [rt("gemini")], defaultId: "gemini", autoSwitch: true }); } catch (e: any) { message = e.message; }
    expect(message).toContain("Groq, Mistral or OpenRouter");
  });
  it("never invents words for an empty transcript", async () => {
    clearCooldowns();
    const f = router({ "api.groq.com": [{ body: { text: "  " } }], "api.mistral.ai": [{ body: { text: "invented" } }] });
    let code = "";
    try { await transcribeWithFailover({ ...base, providers: [rt("groq"), rt("mistral")], defaultId: "groq", autoSwitch: true, fetchImpl: f.fn }); } catch (e: any) { code = e.code; }
    expect(code).toBe("NO_SPEECH");
    expect(f.calls.length).toBe(1);
  });
});
