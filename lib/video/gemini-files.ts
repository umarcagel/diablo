/**
 * Gemini video calls: upload a video file (resumable Files API), wait until Google has processed it,
 * ask a question about it (or about a YouTube link), and delete the upload afterwards.
 * Everything that touches the network or the phone's files can be replaced, so it is tested without either.
 */
import { GEMINI_KEY_HEADER, GEMINI_URL } from "../../shared/gemini";
import { friendlyVideoError, mediaResolutionFor, videoPrompt } from "../../shared/video";

const API = "https://generativelanguage.googleapis.com";

export class VideoError extends Error {
  /** The HTTP status behind the failure, when there was one. */
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

export type Deps = {
  fetchImpl?: typeof fetch;
  /** Sends the file's bytes to the upload address. The default reads straight from the phone's storage. */
  upload?: (url: string, uri: string, sizeBytes: number) => Promise<{ status: number; body: string }>;
  sleep?: (ms: number) => Promise<void>;
  onProgress?: (text: string) => void;
};

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const headers = (key: string, extra: Record<string, string> = {}) => ({ [GEMINI_KEY_HEADER]: key.trim(), ...extra });

async function defaultUpload(url: string, uri: string, sizeBytes: number) {
  const { uploadFileBinary } = await import("./native-upload"); // loaded on demand: needs React Native
  return uploadFileBinary(url, uri, sizeBytes);
}

export type Uploaded = { fileName: string; fileUri: string; mime: string };

export async function uploadVideo(apiKey: string, v: { uri: string; name: string; mime: string; sizeBytes: number }, deps: Deps = {}): Promise<Uploaded> {
  const f = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? wait;
  deps.onProgress?.("Sending the video to Gemini");
  const start = await f(`${API}/upload/v1beta/files`, {
    method: "POST",
    headers: headers(apiKey, {
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(v.sizeBytes),
      "X-Goog-Upload-Header-Content-Type": v.mime,
      "Content-Type": "application/json",
    }),
    body: JSON.stringify({ file: { display_name: v.name.slice(0, 80) } }),
  });
  if (!start.ok) throw new VideoError(friendlyVideoError(start.status, await start.text().catch(() => "")), start.status);
  const url = start.headers.get("x-goog-upload-url");
  if (!url) throw new VideoError("Gemini did not give an upload address. Try again.");

  const sent = await (deps.upload ?? defaultUpload)(url, v.uri, v.sizeBytes);
  if (sent.status < 200 || sent.status >= 300) throw new VideoError(friendlyVideoError(sent.status, sent.body), sent.status);
  let file: { name?: string; uri?: string; mimeType?: string; state?: string };
  try {
    file = (JSON.parse(sent.body) as { file?: typeof file }).file ?? {};
  } catch {
    file = {};
  }
  if (!file.name || !file.uri) throw new VideoError("Gemini accepted the upload but did not confirm it. Try again.");

  // Google needs a little time to process a video before it can be watched.
  deps.onProgress?.("Gemini is preparing the video");
  let state = file.state ?? "PROCESSING";
  for (let i = 0; i < 100 && state === "PROCESSING"; i++) {
    await sleep(Math.min(6000, 2000 + i * 500));
    const r = await f(`${API}/v1beta/${file.name}`, { headers: headers(apiKey) });
    if (!r.ok) throw new VideoError(friendlyVideoError(r.status, await r.text().catch(() => "")), r.status);
    const j = (await r.json().catch(() => ({}))) as { state?: string };
    state = j.state ?? state;
  }
  if (state === "FAILED") throw new VideoError("Gemini could not process that video. Try another file, for example an MP4.");
  if (state !== "ACTIVE") throw new VideoError("Gemini took too long to prepare the video. Try a shorter one.");
  return { fileName: file.name, fileUri: file.uri, mime: file.mimeType ?? v.mime };
}

export async function deleteUpload(apiKey: string, fileName: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  try {
    await fetchImpl(`${API}/v1beta/${fileName}`, { method: "DELETE", headers: headers(apiKey) });
  } catch {
    // Google removes uploads after 48 hours anyway.
  }
}

export type VideoSource = { kind: "file"; fileUri: string; mime: string } | { kind: "youtube"; url: string };

export async function askAboutVideo(apiKey: string, source: VideoSource, question: string, durationMs: number | null, deps: Deps = {}): Promise<string> {
  const f = deps.fetchImpl ?? fetch;
  const media = source.kind === "youtube" ? { fileData: { fileUri: source.url } } : { fileData: { mimeType: source.mime, fileUri: source.fileUri } };
  const resolution = mediaResolutionFor(durationMs);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 170_000);
  deps.onProgress?.("Gemini is watching the video");
  try {
    const res = await f(GEMINI_URL, {
      method: "POST",
      headers: headers(apiKey, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        contents: [{ role: "user", parts: [media, { text: videoPrompt(question) }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 2048, ...(resolution ? { mediaResolution: resolution } : {}) },
      }),
      signal: controller.signal,
    });
    const raw = await res.text().catch(() => "");
    if (!res.ok) {
      console.error("Diablo", `Gemini video request failed. HTTP ${res.status}. Response body: ${raw.slice(0, 600)}`);
      throw new VideoError(friendlyVideoError(res.status, raw), res.status);
    }
    let data: { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }>; promptFeedback?: { blockReason?: string } };
    try {
      data = JSON.parse(raw);
    } catch {
      throw new VideoError("Gemini gave an unreadable answer. Try again.");
    }
    if (data.promptFeedback?.blockReason) throw new VideoError("Gemini declined to describe that video.");
    const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
    if (!text) throw new VideoError("Gemini returned no answer for that video. Try a more specific question.");
    return text;
  } catch (e) {
    if (e instanceof VideoError) throw e;
    if (e instanceof Error && e.name === "AbortError") throw new VideoError("Gemini took too long to watch the video. Try a shorter one.");
    throw new VideoError("Could not reach Gemini. Check the connection and try again.");
  } finally {
    clearTimeout(timer);
  }
}
