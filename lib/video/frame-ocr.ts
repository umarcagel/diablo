/** Without a Gemini key: read the text shown in a few frames of a video, using Mistral OCR. No sound, no pictures: words on screen only. */
import { formatFrameText, framePlan, type FrameText } from "../../shared/video";
import { nativeMedia } from "../media/native";
import { VideoError } from "./gemini-files";

export async function ocrImage(apiKey: string, base64Jpeg: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    const res = await fetchImpl("https://api.mistral.ai/v1/ocr", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "mistral-ocr-latest", document: { type: "image_url", image_url: `data:image/jpeg;base64,${base64Jpeg}` } }),
      signal: controller.signal,
    });
    if (res.status === 429) throw new VideoError("Mistral's free limit is used up for now. Wait a few minutes and try again.");
    if (!res.ok) throw new VideoError(`Mistral could not read a frame (HTTP ${res.status}).`);
    const data = (await res.json()) as { pages?: Array<{ markdown?: string }> };
    return (data.pages ?? []).map((p) => p.markdown ?? "").join("\n").trim();
  } catch (e) {
    if (e instanceof VideoError) throw e;
    throw new VideoError("Could not reach Mistral to read the frames. Check the connection.");
  } finally {
    clearTimeout(timer);
  }
}

/** Reads the text of `count` frames, three at a time. */
export async function readFrameText(apiKey: string, uri: string, durationMs: number, count: number, fetchImpl?: typeof fetch): Promise<string> {
  const media = nativeMedia();
  if (!media) throw new VideoError("This version of Diablo cannot open videos. Please install the newest version.");
  const frames = await media.extractFrames(uri, framePlan(durationMs, count), 1024);
  if (!frames.length) throw new VideoError("No pictures could be taken from that video. Try an MP4 file.");
  const out: FrameText[] = new Array(frames.length);
  let next = 0;
  const worker = async () => {
    while (next < frames.length) {
      const i = next++;
      out[i] = { atMs: frames[i].atMs, text: await ocrImage(apiKey, frames[i].data, fetchImpl) };
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return formatFrameText(out);
}
