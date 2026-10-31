import { describe, expect, it } from "vitest";
import { ENV } from "../server/_core/env";
import { openRouterAudioFormat, transcribeAudioData, transcriptionStatus } from "../server/_core/voiceTranscription";

const audio = (n: number) => Buffer.alloc(n, 1).toString("base64");
type R = { status?: number; body?: unknown } | "throw";
function fakeFetch(replies: R[]) {
  const urls: string[] = [];
  const bodies: any[] = [];
  const fn = (async (url: any, init: any) => {
    urls.push(String(url));
    try { bodies.push(typeof init.body === "string" ? JSON.parse(init.body) : "form"); } catch { bodies.push("form"); }
    const r = replies.shift();
    if (!r || r === "throw") throw new Error("down");
    const status = r.status ?? 200;
    return { ok: status < 400, status, json: async () => r.body } as any;
  }) as typeof fetch;
  return { fn, urls, bodies };
}
function configure(opts: { openrouter?: boolean; forge?: boolean }) {
  ENV.openRouterApiKey = opts.openrouter ? "sk-or-secret-key" : "";
  ENV.forgeApiUrl = opts.forge ? "https://forge.example" : "";
  ENV.forgeApiKey = opts.forge ? "forge-secret-key" : "";
}

describe("voice transcription", () => {
  it("uses OpenRouter's transcription endpoint with the m4a recording", async () => {
    configure({ openrouter: true });
    const f = fakeFetch([{ body: { text: "  remind me to call mum " } }]);
    const r = await transcribeAudioData({ audioBase64: audio(5000), mimeType: "audio/m4a", language: "en" }, f.fn);
    expect("text" in r && r.text).toBe("remind me to call mum");
    expect(f.urls[0]).toBe("https://openrouter.ai/api/v1/audio/transcriptions");
    expect(f.bodies[0].input_audio.format).toBe("m4a");
    expect(f.bodies[0].model).toBe("openai/whisper-1");
    expect(f.bodies[0].language).toBe("en");
  });

  it("falls back to the built-in service when OpenRouter fails", async () => {
    configure({ openrouter: true, forge: true });
    const f = fakeFetch([{ status: 500, body: {} }, { body: { text: "hello", language: "en", duration: 2 } }]);
    const r = await transcribeAudioData({ audioBase64: audio(5000) }, f.fn);
    expect("provider" in r && r.provider).toBe("forge");
    expect("attempts" in r && r.attempts.map((a) => a.ok)).toEqual([false, true]);
  });

  it("explains an unconfigured backend instead of failing vaguely", async () => {
    configure({});
    const r = await transcribeAudioData({ audioBase64: audio(5000) }, fakeFetch([]).fn);
    expect("code" in r && r.code).toBe("NOT_CONFIGURED");
    expect("hint" in r && r.hint).toContain("OPENROUTER_API_KEY");
  });

  it("never reports an empty transcript as success", async () => {
    configure({ openrouter: true, forge: true });
    const f = fakeFetch([{ body: { text: "   " } }]);
    const r = await transcribeAudioData({ audioBase64: audio(5000) }, f.fn);
    expect("code" in r && r.code).toBe("NO_SPEECH");
    expect(f.urls.length).toBe(1);
  });

  it("rejects empty and tiny recordings before calling any provider", async () => {
    configure({ openrouter: true });
    const f = fakeFetch([]);
    const empty = await transcribeAudioData({ audioBase64: "" }, f.fn);
    const tiny = await transcribeAudioData({ audioBase64: audio(300) }, f.fn);
    expect("code" in empty && empty.code).toBe("EMPTY_AUDIO");
    expect("code" in tiny && tiny.code).toBe("AUDIO_TOO_SHORT");
    expect(f.urls.length).toBe(0);
  });

  it("points at the key when the provider rejects it, without leaking secrets", async () => {
    configure({ openrouter: true });
    const f = fakeFetch([{ status: 401, body: { error: { message: "invalid key" } } }]);
    const r = await transcribeAudioData({ audioBase64: audio(5000) }, f.fn);
    expect("code" in r && r.code).toBe("TRANSCRIPTION_FAILED");
    const blob = JSON.stringify(r);
    expect(blob).toContain("HTTP 401");
    expect(blob.includes("sk-or-secret-key")).toBe(false);
    expect("hint" in r && r.hint).toContain("rejected the API key");
  });

  it("reports configuration as booleans only", () => {
    configure({ openrouter: true });
    expect(transcriptionStatus()).toEqual({ openrouter: true, forge: false, model: "openai/whisper-1" });
  });

  it("maps recorder MIME types to provider formats", () => {
    expect(openRouterAudioFormat("audio/m4a")).toBe("m4a");
    expect(openRouterAudioFormat("audio/mp4")).toBe("m4a");
    expect(openRouterAudioFormat("audio/mpeg")).toBe("mp3");
    expect(openRouterAudioFormat("audio/wav")).toBe("wav");
  });
});
