/** Saved YouTube videos on this phone: link, details and text only; the video itself is never downloaded. */
import { appAlert } from "./app-alert";
import { kv } from "./storage";
import { askAboutVideo, VideoError } from "./video/gemini-files";
import { captionsToText, captionTracksFrom, GEMINI_TRANSCRIPT_QUESTION, parseVideos, pickTrack, removeVideo, upsertVideo, videoIdOf, VIDEOS_KEY, watchUrl, type SavedVideo } from "../shared/saved-videos";

export async function loadVideos(): Promise<SavedVideo[]> {
  return parseVideos(await kv.getItem(VIDEOS_KEY));
}
export async function saveVideos(list: SavedVideo[]): Promise<void> {
  await kv.setItem(VIDEOS_KEY, JSON.stringify(list));
}
async function change(fn: (l: SavedVideo[]) => SavedVideo[]): Promise<SavedVideo[]> {
  const next = fn(await loadVideos());
  await saveVideos(next);
  return next;
}

async function timed(url: string, init: RequestInit = {}, ms = 15000): Promise<Response> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: c.signal });
  } finally {
    clearTimeout(t);
  }
}

export type AddResult = { ok: true; video: SavedVideo; fresh: boolean } | { ok: false; error: string };

/** Saves the link and its title/channel right away. Works offline too (title falls back). */
export async function addFromLink(link: string): Promise<AddResult> {
  const id = videoIdOf(link);
  if (!id) return { ok: false, error: "That is not a YouTube video link." };
  const url = watchUrl(id);
  let title = "YouTube video";
  let channel = "";
  try {
    const r = await timed(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`, {}, 8000);
    if (r.ok) {
      const j = (await r.json()) as { title?: string; author_name?: string };
      if (j.title) title = String(j.title).slice(0, 200);
      if (j.author_name) channel = String(j.author_name).slice(0, 100);
    }
  } catch {
    /* offline: keep the plain title */
  }
  const before = await loadVideos();
  const fresh = !before.some((v) => v.id === id);
  const video: SavedVideo = { id, url, title, channel, savedAt: Date.now() };
  const next = upsertVideo(before, video);
  await saveVideos(next);
  return { ok: true, video: next.find((v) => v.id === id) ?? video, fresh };
}

export async function patchVideo(id: string, patch: Partial<SavedVideo>): Promise<SavedVideo[]> {
  return change((l) => l.map((v) => (v.id === id ? { ...v, ...patch, id: v.id, url: v.url } : v)));
}
export const deleteVideo = (id: string) => change((l) => removeVideo(l, id));

export type TextResult = { ok: true; video: SavedVideo } | { ok: false; error: string };

/** YouTube's own captions: free and quick. Unofficial, so it can stop working. */
export async function fetchCaptions(id: string): Promise<TextResult> {
  try {
    const r = await timed(watchUrl(id), { headers: { "Accept-Language": "en-US,en;q=0.9", Cookie: "CONSENT=YES+1; SOCS=CAI" } });
    if (!r.ok) return { ok: false, error: "YouTube did not answer. Try again later." };
    const track = pickTrack(captionTracksFrom(await r.text()));
    if (!track) return { ok: false, error: "No captions found for this video." };
    const c = await timed(`${track.baseUrl}&fmt=json3`);
    const text = c.ok ? captionsToText(await c.text()) : "";
    if (!text) return { ok: false, error: "The captions were empty." };
    const list = await change((l) => l.map((v) => (v.id === id ? { ...v, transcript: { text, source: "captions" as const, lang: track.languageCode, at: Date.now() } } : v)));
    const video = list.find((v) => v.id === id);
    return video ? { ok: true, video } : { ok: false, error: "That video is no longer saved." };
  } catch {
    return { ok: false, error: "Could not reach YouTube. Check your connection." };
  }
}

/** Gemini watches the public video and writes the text. Only after the person agrees. */
export async function geminiTranscript(id: string): Promise<TextResult> {
  try {
    const { getKey } = await import("./providers-store");
    const key = await getKey("gemini");
    if (!key) return { ok: false, error: "This needs a Gemini key. Add one under Model, then try again." };
    const text = (await askAboutVideo(key, { kind: "youtube", url: watchUrl(id) }, GEMINI_TRANSCRIPT_QUESTION, null)).trim();
    if (!text) return { ok: false, error: "Gemini returned no text for this video." };
    const list = await change((l) => l.map((v) => (v.id === id ? { ...v, transcript: { text, source: "gemini" as const, at: Date.now() } } : v)));
    const video = list.find((v) => v.id === id);
    return video ? { ok: true, video } : { ok: false, error: "That video is no longer saved." };
  } catch (e) {
    return { ok: false, error: e instanceof VideoError ? e.message : "Gemini could not watch this video. It may be private or too long." };
  }
}

/** Captions first; if none, asks before using the Gemini allowance. Resolves with the final outcome. */
export function getText(video: SavedVideo): Promise<TextResult | { ok: false; error: string; declined: true }> {
  return fetchCaptions(video.id).then((r) => {
    if (r.ok) return r;
    return new Promise((resolve) => {
      appAlert(
        "No captions found",
        `${r.error}\n\nLet Gemini watch the video and write the text? It uses your Gemini key and part of your daily free allowance (roughly 1 minute of allowance per minute of video). Only public videos work, and AI text can contain mistakes.`,
        [
          { text: "Not now", style: "cancel", onPress: () => resolve({ ok: false, error: r.error, declined: true }) },
          { text: "Use Gemini", onPress: () => void geminiTranscript(video.id).then(resolve) },
        ],
        { onDismiss: () => resolve({ ok: false, error: r.error, declined: true }) },
      );
    });
  });
}
