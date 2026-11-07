import { formatDuration } from "../shared/attachments";
import { ATTACH_LIMITS } from "../shared/attachments";
import { VIDEO_LIMITS, youtubeUrl } from "../shared/video";
import { wrapUntrusted } from "../shared/research";
import { videoStore } from "./video/store";
import { VideoError, askAboutVideo, deleteUpload, uploadVideo } from "./video/gemini-files";
import { readFrameText } from "./video/frame-ocr";
import { nativeMedia } from "./media/native";

export type VideoOutcome = { ok: boolean; summary: string; result?: Record<string, unknown>; error?: string };
type Args = Record<string, string | number | boolean>;
type Confirm = (message: string) => Promise<boolean>;

/** Everything that touches the network, the phone or the clock can be replaced, so the flow is tested without them. */
export type VideoDeps = {
  getKey?: (id: "gemini" | "mistral") => Promise<string | null>;
  upload?: typeof uploadVideo;
  ask?: typeof askAboutVideo;
  remove?: typeof deleteUpload;
  ocr?: typeof readFrameText;
  probe?: (uri: string) => Promise<number | null>;
  now?: () => number;
};

const fail = (e: string): VideoOutcome => ({ ok: false, error: e, summary: e });
const NOTE = "Answer from this only. Say what the video shows or says, with times if useful. If it did not answer the question, say so; never guess.";

async function defaultGetKey(id: "gemini" | "mistral") {
  const { getKey } = await import("./providers-store"); // loaded on demand: needs React Native
  return getKey(id);
}
async function defaultProbe(uri: string) {
  try {
    const info = await nativeMedia()?.videoInfo(uri);
    return info && info.durationMs > 0 ? info.durationMs : null;
  } catch {
    return null;
  }
}
const mb = (bytes: number) => Math.max(1, Math.round(bytes / (1024 * 1024)));

export async function runVideoTool(name: string, a: Args, confirm: Confirm, deps: VideoDeps = {}): Promise<VideoOutcome> {
  const getKey = deps.getKey ?? defaultGetKey;
  const upload = deps.upload ?? uploadVideo;
  const ask = deps.ask ?? askAboutVideo;
  const remove = deps.remove ?? deleteUpload;
  const ocr = deps.ocr ?? readFrameText;
  const probe = deps.probe ?? defaultProbe;
  const now = deps.now ?? Date.now;

  try {
    if (name === "video_forget") {
      const key = await getKey("gemini");
      for (const v of videoStore.list()) if (v.remote && key) await remove(key, v.remote.fileName);
      videoStore.clear();
      return { ok: true, summary: "Forgot the videos", result: { forgotten: true } };
    }

    if (name === "video_text") {
      const key = await getKey("mistral");
      if (!key) return fail("Reading on-screen text without Gemini needs a Mistral key. Add one in Menu > AI providers.");
      const v = videoStore.find(String(a.video ?? ""));
      if (!v) return fail("No video is attached. Ask the user to attach one with the paperclip.");
      const duration = v.durationMs ?? (await probe(v.uri));
      if (!duration) return fail("That video could not be opened. Try an MP4 file.");
      const text = await ocr(key, v.uri, duration, Math.floor(Number(a.frames ?? VIDEO_LIMITS.frames.default)) || VIDEO_LIMITS.frames.default);
      return { ok: true, summary: `Read on-screen text from ${v.name}`, result: { text: wrapUntrusted(text), note: "This is only the words shown on screen in a few frames, with no sound and no pictures. Say that, and do not describe what you did not read." } };
    }

    if (name !== "video_watch") return fail("Unknown video action.");
    const question = String(a.question ?? "").trim();
    const key = await getKey("gemini");
    if (!key) return fail("Watching a video needs a Gemini key (the free one works). Add it in Menu > AI providers. If a Mistral key is saved, video_text can read words shown on screen instead.");

    const link = String(a.url ?? "").trim();
    if (link) {
      const yt = youtubeUrl(link);
      if (!yt) return fail("Only YouTube links can be watched by link. For another site, save the video to the phone and attach it.");
      const text = await ask(key, { kind: "youtube", url: yt }, question, null);
      return { ok: true, summary: "Watched the YouTube video", result: { answer: wrapUntrusted(text), source: yt, note: NOTE } };
    }

    const v = videoStore.find(String(a.video ?? ""));
    if (!v) return fail("No video is attached. Ask the user to attach one with the paperclip, or give a YouTube link.");
    if (v.sizeBytes > ATTACH_LIMITS.maxVideoBytes) return fail(`That video is ${mb(v.sizeBytes)} MB. The limit is ${mb(ATTACH_LIMITS.maxVideoBytes)} MB. Trim it or pick a shorter one.`);
    const duration = v.durationMs ?? (await probe(v.uri));
    if (duration && duration > VIDEO_LIMITS.maxDurationMs) return fail(`That video is ${formatDuration(duration)} long. Videos over ${formatDuration(VIDEO_LIMITS.maxDurationMs)} do not fit the free Gemini limits. Trim it first.`);

    const fresh = (r: typeof v.remote) => (r && now() - r.at < VIDEO_LIMITS.reuseMs ? r : null);
    let remote = fresh(v.remote);
    const send = async () => {
      if (v.sizeBytes > VIDEO_LIMITS.askAboveBytes && !(await confirm(`Send this ${mb(v.sizeBytes)} MB video to Google's Gemini so it can be watched? It uses mobile data.`))) return null;
      const up = await upload(key, { uri: v.uri, name: v.name, mime: v.mime, sizeBytes: v.sizeBytes });
      const r = { ...up, at: now() };
      videoStore.setRemote(v.id, r);
      return r;
    };
    if (!remote) {
      if (v.remote) await remove(key, v.remote.fileName);
      remote = await send();
      if (!remote) return fail("The user did not allow the upload. Do not try again unless they ask.");
    }
    let text: string;
    try {
      text = await ask(key, { kind: "file", fileUri: remote.fileUri, mime: remote.mime }, question, duration ?? null);
    } catch (e) {
      // The uploaded copy may have been removed by Google: upload again once.
      if (e instanceof VideoError && (e.status === 403 || e.status === 404)) {
        videoStore.setRemote(v.id, undefined);
        const again = await send();
        if (!again) return fail("The user did not allow the upload. Do not try again unless they ask.");
        text = await ask(key, { kind: "file", fileUri: again.fileUri, mime: again.mime }, question, duration ?? null);
      } else throw e;
    }
    return { ok: true, summary: `Watched ${v.name}`, result: { answer: wrapUntrusted(text), video: v.name, length: duration ? formatDuration(duration) : "unknown", note: NOTE } };
  } catch (e) {
    return fail(e instanceof VideoError ? e.message : e instanceof Error && e.message ? e.message : "That did not work.");
  }
}
