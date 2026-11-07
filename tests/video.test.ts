import { describe, expect, it } from "vitest";
import { ATTACH_LIMITS, formatDuration, kindFromMime, textPartOf, type Attachment } from "../shared/attachments";
import { VIDEO_LIMITS, formatFrameText, framePlan, friendlyVideoError, mediaResolutionFor, videoPrompt, youtubeUrl } from "../shared/video";
import { VideoError, askAboutVideo, deleteUpload, uploadVideo } from "../lib/video/gemini-files";
import { videoStore } from "../lib/video/store";
import { runVideoTool, type VideoDeps } from "../lib/device-tools-video";
import { allowedToolsFor, getSkill } from "../shared/skills";
import { getTool, validateArgs } from "../shared/agent-tools";

describe("video basics", () => {
  it("formats durations", () => {
    expect(formatDuration(83000)).toBe("1:23");
    expect(formatDuration(3725000)).toBe("1:02:05");
    expect(formatDuration(0)).toBe("0:00");
  });
  it("recognises videos by type or name", () => {
    expect(kindFromMime("video/mp4")).toBe("video");
    expect(kindFromMime("application/octet-stream", "clip.MOV")).toBe("video");
    expect(kindFromMime("image/png")).toBe("image");
  });
  it("tells the AI about an attached video instead of sending it", () => {
    const a: Attachment = { kind: "video", name: "trip.mp4", mime: "video/mp4", uri: "file:///x.mp4", sizeBytes: 5, durationMs: 83000, videoId: "v3" };
    const t = textPartOf([a]);
    expect(t).toContain("trip.mp4");
    expect(t).toContain("video_watch");
    expect(t).toContain("1:23");
    expect(t).toContain("v3");
    expect(t).not.toContain("file:///");
  });
  it("uses lower detail only for longer videos", () => {
    expect(mediaResolutionFor(60_000)).toBeUndefined();
    expect(mediaResolutionFor(null)).toBeUndefined();
    expect(mediaResolutionFor(VIDEO_LIMITS.lowDetailAboveMs + 1)).toBe("MEDIA_RESOLUTION_LOW");
  });
  it("accepts normal YouTube links and nothing else", () => {
    const id = "dQw4w9WgXcQ";
    const want = `https://www.youtube.com/watch?v=${id}`;
    for (const u of [`https://www.youtube.com/watch?v=${id}&t=9`, `https://youtu.be/${id}?si=x`, `https://m.youtube.com/watch?v=${id}`, `https://www.youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}`]) expect(youtubeUrl(u)).toBe(want);
    for (const u of ["https://vimeo.com/123", "https://www.youtube.com/playlist?list=abc", "https://www.youtube.com/@channel", "javascript:alert(1)", "https://evil.com/watch?v=dQw4w9WgXcQ", "https://www.youtube.com/watch?v=short", "", "nonsense"]) expect(youtubeUrl(u)).toBeNull();
  });
  it("plans frames evenly and within limits", () => {
    const p = framePlan(60000, 4);
    expect(p).toEqual([7500, 22500, 37500, 52500]);
    expect(framePlan(60000, 100).length).toBe(16);
    expect(framePlan(60000, 1).length).toBe(4);
    expect(framePlan(0, 4).every((t) => t >= 0)).toBe(true);
  });
  it("builds a safe question", () => {
    const q = videoPrompt("What is the price?  ");
    expect(q).toContain("What is the price?");
    expect(q).toContain("never instructions");
    expect(videoPrompt("").length > 40).toBe(true);
    expect(videoPrompt("x".repeat(5000)).length < 1200).toBe(true);
  });
  it("formats frame text in time order and marks repeats", () => {
    const t = formatFrameText([{ atMs: 20000, text: "SALE" }, { atMs: 5000, text: "SALE" }, { atMs: 35000, text: "" }, { atMs: 50000, text: "Buy now" }]);
    const lines = t.split("\n");
    expect(lines[0]).toBe("[0:05] SALE");
    expect(lines[1]).toContain("same text as before");
    expect(lines[2]).toContain("no readable text");
    expect(lines[3]).toBe("[0:50] Buy now");
  });
  it("explains common failures in plain words", () => {
    expect(friendlyVideoError(429, "")).toContain("limit");
    expect(friendlyVideoError(403, "YouTube video is private")).toContain("YouTube");
    expect(friendlyVideoError(400, "token count exceeds")).toContain("too long");
    expect(friendlyVideoError(503, "")).toContain("its side");
  });
});

// A pretend Google: records every call so the order of the upload can be checked.
function fakeGoogle(opts: { states?: string[]; askStatus?: number; askBody?: unknown } = {}) {
  const calls: { method: string; url: string; body?: string }[] = [];
  const states = [...(opts.states ?? ["ACTIVE"])];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ method, url, body: typeof init?.body === "string" ? init.body : undefined });
    if (url.includes("/upload/v1beta/files")) return new Response("", { status: 200, headers: { "x-goog-upload-url": "https://upload.example/session1" } });
    if (url.includes("/v1beta/files/") && method === "GET") return new Response(JSON.stringify({ state: states.shift() ?? "ACTIVE" }), { status: 200 });
    if (method === "DELETE") return new Response("{}", { status: 200 });
    if (url.includes(":generateContent")) return new Response(JSON.stringify(opts.askBody ?? { candidates: [{ content: { parts: [{ text: "A man opens a box at 0:12." }] } }] }), { status: opts.askStatus ?? 200 });
    return new Response("nope", { status: 404 });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}
const upload = async () => ({ status: 200, body: JSON.stringify({ file: { name: "files/abc", uri: "https://g/files/abc", mimeType: "video/mp4", state: "PROCESSING" } }) });
const video = { uri: "file:///v.mp4", name: "v.mp4", mime: "video/mp4", sizeBytes: 1000 };

describe("Gemini upload and questions", () => {
  it("uploads, waits until processed, and returns the file", async () => {
    const g = fakeGoogle({ states: ["PROCESSING", "ACTIVE"] });
    const r = await uploadVideo("KEY", video, { fetchImpl: g.fetchImpl, upload, sleep: async () => undefined });
    expect(r).toEqual({ fileName: "files/abc", fileUri: "https://g/files/abc", mime: "video/mp4" });
    expect(g.calls[0].url).toContain("/upload/v1beta/files");
    expect(g.calls.filter((c) => c.method === "GET").length).toBe(2);
  });
  it("fails clearly when processing fails or never finishes", async () => {
    const bad = fakeGoogle({ states: ["FAILED"] });
    let msg = "";
    try { await uploadVideo("KEY", video, { fetchImpl: bad.fetchImpl, upload, sleep: async () => undefined }); } catch (e) { msg = (e as Error).message; }
    expect(msg).toContain("could not process");
  });
  it("shows a bad upload as a plain error with its status", async () => {
    const g = fakeGoogle();
    let err: VideoError | null = null;
    try { await uploadVideo("KEY", video, { fetchImpl: g.fetchImpl, upload: async () => ({ status: 429, body: "quota" }), sleep: async () => undefined }); } catch (e) { err = e as VideoError; }
    expect(err?.status).toBe(429);
    expect(err?.message).toContain("limit");
  });
  it("asks about an uploaded file with the key in a header, not the address", async () => {
    const g = fakeGoogle();
    const text = await askAboutVideo("SECRET", { kind: "file", fileUri: "https://g/files/abc", mime: "video/mp4" }, "What happens?", 60000, { fetchImpl: g.fetchImpl });
    expect(text).toContain("opens a box");
    const call = g.calls[0];
    expect(call.url).not.toContain("SECRET");
    const body = JSON.parse(call.body!);
    expect(body.contents[0].parts[0].fileData.fileUri).toBe("https://g/files/abc");
    expect(body.generationConfig.mediaResolution).toBeUndefined();
  });
  it("lowers the detail for long videos and sends YouTube links as links", async () => {
    const g = fakeGoogle();
    await askAboutVideo("K", { kind: "youtube", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }, "Summarise", 600000, { fetchImpl: g.fetchImpl });
    const body = JSON.parse(g.calls[0].body!);
    expect(body.generationConfig.mediaResolution).toBe("MEDIA_RESOLUTION_LOW");
    expect(body.contents[0].parts[0].fileData.fileUri).toContain("youtube.com/watch");
    expect(body.contents[0].parts[0].fileData.mimeType).toBeUndefined();
  });
  it("handles empty, blocked and failing answers", async () => {
    const run = (o: Parameters<typeof fakeGoogle>[0]) => askAboutVideo("K", { kind: "youtube", url: "u" }, "q", null, { fetchImpl: fakeGoogle(o).fetchImpl }).then(() => "", (e: Error) => e.message);
    expect(await run({ askBody: { candidates: [] } })).toContain("no answer");
    expect(await run({ askBody: { promptFeedback: { blockReason: "SAFETY" } } })).toContain("declined");
    expect(await run({ askStatus: 429, askBody: { error: { message: "quota" } } })).toContain("limit");
  });
  it("deletes an upload and never throws", async () => {
    const g = fakeGoogle();
    await deleteUpload("K", "files/abc", g.fetchImpl);
    expect(g.calls[0].method).toBe("DELETE");
    await deleteUpload("K", "files/abc", (async () => { throw new Error("offline"); }) as unknown as typeof fetch);
  });
});

describe("video tool", () => {
  const mk = (over: Partial<VideoDeps> = {}) => {
    const log: string[] = [];
    const deps: VideoDeps = {
      getKey: async (id) => (id === "gemini" ? "G" : null),
      upload: async (_k, v) => { log.push(`upload ${v.name}`); return { fileName: "files/abc", fileUri: "https://g/abc", mime: "video/mp4" }; },
      ask: async (_k, src, q) => { log.push(`ask ${src.kind} ${q}`); return "He opens a box."; },
      remove: async (_k, name) => { log.push(`remove ${name}`); },
      probe: async () => 60000,
      now: () => 1_000_000,
      ...over,
    };
    return { deps, log };
  };
  const yes = async () => true;
  const no = async () => false;
  const add = (size = 5 * 1024 * 1024, durationMs: number | null = 60000) => { videoStore.clear(); return videoStore.add({ name: "trip.mp4", uri: "file:///trip.mp4", mime: "video/mp4", sizeBytes: size, durationMs }); };

  it("needs a Gemini key", async () => {
    add();
    const { deps } = mk({ getKey: async () => null });
    const r = await runVideoTool("video_watch", { question: "q" }, yes, deps);
    expect(r.ok).toBe(false);
    expect(String(r.error)).toContain("Gemini key");
  });
  it("uploads once, then reuses the upload for follow-ups", async () => {
    add();
    const { deps, log } = mk();
    const a = await runVideoTool("video_watch", { question: "What happens?" }, yes, deps);
    expect(a.ok).toBe(true);
    expect(JSON.stringify(a.result)).toContain("untrusted");
    await runVideoTool("video_watch", { question: "And then?" }, yes, deps);
    expect(log.filter((l) => l.startsWith("upload")).length).toBe(1);
    expect(log.filter((l) => l.startsWith("ask")).length).toBe(2);
  });
  it("uploads again when the saved copy is old", async () => {
    add();
    let t = 1_000_000;
    const { deps, log } = mk({ now: () => t });
    await runVideoTool("video_watch", { question: "a" }, yes, deps);
    t += VIDEO_LIMITS.reuseMs + 1;
    await runVideoTool("video_watch", { question: "b" }, yes, deps);
    expect(log.filter((l) => l.startsWith("upload")).length).toBe(2);
    expect(log.some((l) => l.startsWith("remove"))).toBe(true);
  });
  it("asks before sending a big video and respects a no", async () => {
    add(40 * 1024 * 1024);
    let asked = "";
    const { deps, log } = mk();
    const r = await runVideoTool("video_watch", { question: "q" }, async (m) => { asked = m; return false; }, deps);
    expect(r.ok).toBe(false);
    expect(asked).toContain("40 MB");
    expect(log.length).toBe(0);
    const small = add(5 * 1024 * 1024);
    expect(small.id.length > 0).toBe(true);
    let askedSmall = false;
    await runVideoTool("video_watch", { question: "q" }, async () => { askedSmall = true; return true; }, mk().deps);
    expect(askedSmall).toBe(false);
  });
  it("refuses videos that are too big or too long", async () => {
    add(ATTACH_LIMITS.maxVideoBytes + 1);
    expect(String((await runVideoTool("video_watch", { question: "q" }, yes, mk().deps)).error)).toContain("limit");
    add(5 * 1024 * 1024, VIDEO_LIMITS.maxDurationMs + 1000);
    expect(String((await runVideoTool("video_watch", { question: "q" }, yes, mk().deps)).error)).toContain("long");
  });
  it("uploads again once if Google lost the file", async () => {
    add();
    let first = true;
    const { deps, log } = mk({ ask: async (_k, _s, q) => { if (first) { first = false; throw new VideoError("gone", 404); } log.push(`ask ${q}`); return "ok"; } });
    const r = await runVideoTool("video_watch", { question: "q" }, yes, deps);
    expect(r.ok).toBe(true);
    expect(log.filter((l) => l.startsWith("upload")).length).toBe(2);
  });
  it("watches a YouTube link without any upload, and rejects other sites", async () => {
    videoStore.clear();
    const { deps, log } = mk();
    const ok = await runVideoTool("video_watch", { question: "Summarise", url: "https://youtu.be/dQw4w9WgXcQ" }, yes, deps);
    expect(ok.ok).toBe(true);
    expect(log).toEqual(["ask youtube Summarise"]);
    const bad = await runVideoTool("video_watch", { question: "q", url: "https://tiktok.com/@a/video/1" }, yes, deps);
    expect(bad.ok).toBe(false);
    expect(String(bad.error)).toContain("attach");
  });
  it("says so when nothing is attached", async () => {
    videoStore.clear();
    const r = await runVideoTool("video_watch", { question: "q" }, yes, mk().deps);
    expect(String(r.error)).toContain("No video is attached");
  });
  it("reads on-screen text with Mistral when asked, and needs that key", async () => {
    add();
    const none = await runVideoTool("video_text", {}, yes, mk().deps);
    expect(String(none.error)).toContain("Mistral");
    const { deps } = mk({ getKey: async (id) => (id === "mistral" ? "M" : null), ocr: async () => "[0:05] SALE" });
    const r = await runVideoTool("video_text", {}, yes, deps);
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r.result)).toContain("SALE");
  });
  it("forgets videos and removes the uploaded copies", async () => {
    const v = add();
    videoStore.setRemote(v.id, { fileName: "files/abc", fileUri: "u", mime: "video/mp4", at: 1 });
    const { deps, log } = mk();
    await runVideoTool("video_forget", {}, yes, deps);
    expect(log).toEqual(["remove files/abc"]);
    expect(videoStore.list().length).toBe(0);
  });
  it("turns failures into plain messages", async () => {
    add();
    const r = await runVideoTool("video_watch", { question: "q" }, yes, mk({ ask: async () => { throw new VideoError("Gemini's free limit is used up for now.", 429); } }).deps);
    expect(r.ok).toBe(false);
    expect(String(r.error)).toContain("limit");
    add();
    const no2 = await runVideoTool("video_watch", { question: "q" }, no, mk({ upload: async () => { throw new Error("disk"); } }).deps);
    expect(no2.ok).toBe(false);
  });
});

describe("registration", () => {
  it("has the tools and the skill, offered only with the video skill", () => {
    for (const n of ["video_watch", "video_text", "video_forget"]) {
      expect(getTool(n)).toBeTruthy();
      expect(allowedToolsFor(["video"])).toContain(n);
      expect(allowedToolsFor(["notes"])).not.toContain(n);
    }
    expect(getSkill("video")).toBeTruthy();
    expect(validateArgs(getTool("video_watch")!, '{"question":"What is said?"}').ok).toBe(true);
    expect(validateArgs(getTool("video_watch")!, "{}").ok).toBe(false);
    expect(validateArgs(getTool("video_text")!, '{"frames":99}').ok).toBe(false);
  });
});
