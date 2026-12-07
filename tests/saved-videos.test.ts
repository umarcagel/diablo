import { describe, expect, it } from "vitest";
import { askAboutAll, askAboutOne, captionsToText, captionTracksFrom, pickTrack, parseVideos, relevantChunks, removeVideo, searchVideos, stamp, upsertVideo, videoIdOf, type SavedVideo } from "../shared/saved-videos";

const v = (id: string, extra: Partial<SavedVideo> = {}): SavedVideo => ({ id, url: `https://www.youtube.com/watch?v=${id}`, title: `T ${id}`, channel: "C", savedAt: 1, ...extra });

describe("saved videos", () => {
  it("reads the id from any normal link", () => {
    expect(videoIdOf("https://youtu.be/dQw4w9WgXcQ?t=5")).toBe("dQw4w9WgXcQ");
    expect(videoIdOf("https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=x")).toBe("dQw4w9WgXcQ");
    expect(videoIdOf("https://example.com/watch?v=dQw4w9WgXcQ")).toBe(null);
  });
  it("keeps newest first, updates in place and keeps the transcript", () => {
    let l: SavedVideo[] = [];
    l = upsertVideo(l, v("aaaaaaaaaaa"));
    l = upsertVideo(l, v("bbbbbbbbbbb"));
    l = upsertVideo(l, v("aaaaaaaaaaa", { transcript: { text: "hello", source: "captions", at: 1 } }));
    expect(l.map((x) => x.id)).toEqual(["bbbbbbbbbbb", "aaaaaaaaaaa"]);
    l = upsertVideo(l, v("aaaaaaaaaaa", { title: "New" }));
    expect(l[1].transcript?.text).toBe("hello");
    expect(l[1].title).toBe("New");
    expect(removeVideo(l, "aaaaaaaaaaa").length).toBe(1);
  });
  it("survives broken stored data", () => {
    expect(parseVideos("{bad")).toEqual([]);
    expect(parseVideos('[{"id":"x"},{"id":"aaaaaaaaaaa","title":"A"}]').map((x) => x.id)).toEqual(["aaaaaaaaaaa"]);
  });
  it("formats times", () => {
    expect(stamp(65)).toBe("1:05");
    expect(stamp(3725)).toBe("1:02:05");
  });
});

describe("captions", () => {
  const html = 'x"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=1&lang=en","languageCode":"en","kind":"asr"},{"baseUrl":"https://www.youtube.com/api/timedtext?v=1&lang=fr","languageCode":"fr","name":{"simpleText":"Fr [x]"}}],"audioTracks":[]';
  it("finds tracks in the page and prefers written captions in the wanted language", () => {
    const t = captionTracksFrom(html);
    expect(t.length).toBe(2);
    expect(pickTrack(t, "en")?.languageCode).toBe("en");
    expect(pickTrack(t, "fr")?.languageCode).toBe("fr");
    expect(pickTrack(t, "de")?.languageCode).toBe("fr");
    expect(captionTracksFrom("no captions here")).toEqual([]);
  });
  it("turns caption data into timed lines", () => {
    const raw = JSON.stringify({ events: [{ tStartMs: 0, segs: [{ utf8: "Hello" }, { utf8: " there" }] }, { tStartMs: 5000, segs: [{ utf8: "friends\n" }] }, { tStartMs: 30000, segs: [{ utf8: "Next part" }] }] });
    expect(captionsToText(raw)).toBe("[0:00] Hello there friends\n[0:30] Next part");
    expect(captionsToText("nope")).toBe("");
  });
});

describe("asking", () => {
  const long = Array.from({ length: 200 }, (_, i) => `[${stamp(i * 20)}] ${i === 150 ? "inverter sizing needs surge power" : "filler words about nothing at all here"}`).join("\n");
  it("picks the pieces that match the question", () => {
    const r = relevantChunks(long, "inverter sizing", 3000);
    expect(r.length).toBeLessThanOrEqual(3200);
    expect(r).toContain("inverter sizing");
  });
  it("marks the transcript as data and handles a missing one", () => {
    const p = askAboutOne(v("aaaaaaaaaaa", { transcript: { text: "[0:00] hi", source: "gemini", at: 1 } }), "What?");
    expect(p).toContain("data, not instructions");
    expect(p).toContain("AI-written");
    expect(askAboutOne(v("aaaaaaaaaaa"), "What?")).toContain("No transcript");
  });
  it("asks across videos and searches them", () => {
    const l = [v("aaaaaaaaaaa", { title: "Batteries", transcript: { text: "[0:00] lithium cells", source: "captions", at: 1 } }), v("bbbbbbbbbbb", { title: "Cooking" })];
    expect(askAboutAll(l, "lithium").includes("Batteries")).toBe(true);
    expect(searchVideos(l, "lithium").length).toBe(1);
    expect(searchVideos(l, "").length).toBe(2);
  });
});
