import { describe, expect, it } from "vitest";
import { GEMINI_KEY_HEADER, GEMINI_MODEL, GEMINI_URL } from "../shared/gemini";
import { PROVIDERS } from "../shared/providers";
import { geminiChat, toGeminiContents } from "../lib/gemini";
import { chatWithFailover, clearCooldowns } from "../lib/failover";

function fake(status: number, body: unknown, raw?: string) {
  const calls: any[] = [];
  const fn = (async (url: any, init: any) => {
    calls.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    const text = raw ?? JSON.stringify(body);
    return { ok: status < 400, status, text: async () => text } as any;
  }) as typeof fetch;
  return { fn, calls };
}
const ok = (t: string) => ({ candidates: [{ content: { parts: [{ text: t }] } }] });
const hi = [{ role: "user" as const, content: "hello there" }];

describe("Gemini native request", () => {
  it("uses exactly the requested model and URL", () => {
    expect(GEMINI_MODEL).toBe("gemini-3.5-flash");
    expect(GEMINI_URL).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent");
    expect(PROVIDERS.gemini.defaultModel).toBe(GEMINI_MODEL);
    expect(PROVIDERS.gemini.chatUrl).toBe(GEMINI_URL);
    expect((GEMINI_URL.match(/models\//g) ?? []).length).toBe(1);
    expect(GEMINI_URL.endsWith(":generateContent")).toBe(true);
  });

  it("sends the trimmed key in x-goog-api-key and the contents/parts/text body", async () => {
    const f = fake(200, ok("Hi!"));
    const r = await geminiChat("  AIzaKEY123\n", hi, undefined, f.fn);
    expect(f.calls[0].url).toBe(GEMINI_URL);
    expect(GEMINI_KEY_HEADER).toBe("x-goog-api-key");
    expect(f.calls[0].headers["x-goog-api-key"]).toBe("AIzaKEY123");
    expect(f.calls[0].headers.Authorization).toBeUndefined();
    expect(f.calls[0].body.contents).toEqual([{ role: "user", parts: [{ text: "hello there" }] }]);
    expect(r.type === "final" && r.text).toBe("Hi!");
  });

  it("joins the text parts of candidates[0] (a reply can arrive in several parts)", async () => {
    const f = fake(200, { candidates: [{ content: { parts: [{ text: "first" }, { text: "second" }] } }, { content: { parts: [{ text: "other" }] } }] });
    const r = await geminiChat("k-123456789", hi, undefined, f.fn);
    expect(r.type === "final" && r.text).toBe("firstsecond");
  });

  it("builds alternating turns from a longer conversation", () => {
    const c = toGeminiContents([
      { role: "assistant", content: "stray" },
      { role: "user", content: "a" },
      { role: "user", content: "b" },
      { role: "assistant", content: "c" },
      { role: "tool", toolCallId: "1", name: "calculate", content: '{"ok":true}' },
    ]);
    expect(c.map((x) => x.role)).toEqual(["user", "model", "user"]);
    expect(c[0].parts[0].text).toBe("a\nb");
  });
});

describe("Gemini errors are real, logged and shown", () => {
  const withErrorSpy = async (fn: () => Promise<void>) => {
    const original = console.error;
    const logged: unknown[][] = [];
    console.error = (...a: unknown[]) => void logged.push(a);
    try { await fn(); } finally { console.error = original; }
    return logged;
  };

  it("logs status and full body, and throws the provider's own message", async () => {
    const body = { error: { code: 404, message: "models/gemini-3.5-flash is not found for API version v1beta", status: "NOT_FOUND" } };
    const f = fake(404, body);
    let message = "";
    const logged = await withErrorSpy(async () => {
      try { await geminiChat("k-123456789", hi, undefined, f.fn); } catch (e: any) { message = e.message; }
    });
    expect(message).toContain("HTTP 404");
    expect(message).toContain("is not found for API version v1beta");
    expect(message.includes("unavailable")).toBe(false);
    expect(logged.length).toBe(1);
    expect(logged[0][0]).toBe("Diablo");
    expect(String(logged[0][1])).toContain("HTTP 404");
    expect(String(logged[0][1])).toContain(JSON.stringify(body));
  });

  it("reports empty or blocked replies with the response body", async () => {
    const f = fake(200, { promptFeedback: { blockReason: "SAFETY" } });
    let message = "";
    await withErrorSpy(async () => { try { await geminiChat("k-123456789", hi, undefined, f.fn); } catch (e: any) { message = e.message; } });
    expect(message).toContain("no text");
    expect(message).toContain("SAFETY");
  });

  it("handles non-JSON error bodies", async () => {
    const f = fake(502, null, "<html>Bad gateway</html>");
    let message = "";
    await withErrorSpy(async () => { try { await geminiChat("k-123456789", hi, undefined, f.fn); } catch (e: any) { message = e.message; } });
    expect(message).toContain("HTTP 502");
    expect(message).toContain("Bad gateway");
  });

  it("shows Gemini's real message through the app's failover layer", async () => {
    clearCooldowns();
    const f = fake(400, { error: { message: "API key not valid. Please pass a valid API key." } });
    let message = "";
    await withErrorSpy(async () => {
      try {
        await chatWithFailover({ messages: hi }, { providers: [{ id: "gemini", apiKey: "bad-key-123", model: "gemini-pro-old" }], defaultId: "gemini", autoSwitch: true, fetchImpl: f.fn });
      } catch (e: any) { message = e.message; }
    });
    expect(message).toContain("API key not valid");
    expect(f.calls[0].url).toBe(GEMINI_URL); // a saved model override is ignored for Gemini
  });
});

import { chatWithFailover, clearCooldowns } from "../lib/failover";

describe("Gemini with tools", () => {
  it("runs a tool call through the loop, echoes the signature, and answers", async () => {
    clearCooldowns();
    const bodies: any[] = [];
    let n = 0;
    const fetchImpl = (async (_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      n += 1;
      const payload =
        n === 1
          ? { candidates: [{ content: { parts: [{ functionCall: { name: "calculate", args: { expression: "2+3" } }, thoughtSignature: "SIG1" }] } }] }
          : { candidates: [{ content: { parts: [{ text: "It is 5." }] } }] };
      return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(payload), json: async () => payload } as unknown as Response;
    }) as unknown as typeof fetch;
    const r = await chatWithFailover(
      { messages: [{ role: "user", content: "what is 2+3" }], context: { allowedTools: ["calculate"] } },
      { providers: [{ id: "gemini", apiKey: " key\n" }], defaultId: "gemini", autoSwitch: false, fetchImpl },
    );
    expect(r.result.type).toBe("final");
    expect((r.result as any).text).toBe("It is 5.");
    expect(bodies[0].tools[0].functionDeclarations[0].name).toBe("calculate");
    const turn2 = JSON.stringify(bodies[1].contents);
    expect(turn2.includes("SIG1")).toBe(true);
    expect(turn2.includes("functionResponse")).toBe(true);
  });

  it("hands device tools (set_alarm) back to the phone", async () => {
    clearCooldowns();
    const payload = { candidates: [{ content: { parts: [{ functionCall: { name: "set_alarm", args: { time: "11:02" } } }] } }] };
    const fetchImpl = (async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(payload), json: async () => payload }) as unknown as Response) as unknown as typeof fetch;
    const r = await chatWithFailover(
      { messages: [{ role: "user", content: "set alarm for 11:02" }], context: { allowedTools: ["set_alarm"] } },
      { providers: [{ id: "gemini", apiKey: "k" }], defaultId: "gemini", autoSwitch: false, fetchImpl },
    );
    expect(r.result.type).toBe("device_tools");
    expect((r.result as any).calls[0].name).toBe("set_alarm");
  });
});

import { toGeminiAgentContents } from "../lib/gemini";
import { filterForAttachments, prepareMessages } from "../lib/attachments-prep";

describe("attachments", () => {
  const img = { kind: "image" as const, name: "a.jpg", mime: "image/jpeg", data: "QUJD" };
  const pdf = { kind: "pdf" as const, name: "a.pdf", mime: "application/pdf", data: "UERG" };
  it("sends images and PDFs to Gemini as inline data", () => {
    const c = toGeminiAgentContents([{ role: "user", content: "what is this", attachments: [img, pdf] }]);
    const parts = c[0].parts as any[];
    expect(parts[0].inlineData.mimeType).toBe("image/jpeg");
    expect(parts[1].inlineData.mimeType).toBe("application/pdf");
    expect(parts[2].text).toBe("what is this");
  });
  it("filters providers by what they can read", () => {
    expect(filterForAttachments(["groq", "gemini"], [img])).toEqual(["gemini"]);
    expect(filterForAttachments(["groq", "openrouter"], [pdf])).toEqual([]);
    expect(filterForAttachments(["groq", "mistral"], [pdf])).toEqual(["groq", "mistral"]);
  });
  it("turns a PDF into text for non-Gemini providers via Mistral OCR", async () => {
    const f = (async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ pages: [{ markdown: "Total: 42" }] }) }) as unknown as Response) as unknown as typeof fetch;
    const out = await prepareMessages([{ role: "user", content: "total?", attachments: [pdf] }], "groq", "mk", new Map(), f);
    const a = (out[0] as any).attachments[0];
    expect(a.kind).toBe("text");
    expect(a.text).toBe("Total: 42");
    const same = await prepareMessages([{ role: "user", content: "x", attachments: [pdf] }], "gemini", undefined, new Map(), f);
    expect((same[0] as any).attachments[0].kind).toBe("pdf");
  });
});
