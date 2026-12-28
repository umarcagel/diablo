import { describe, expect, it } from "vitest";
import { advance, back, currentTrack, nextRepeat, setShuffle, songTitle, startQueue } from "../shared/music-queue";

const t = (n: string) => ({ path: `Music/${n}.mp3`, name: `${n}.mp3` });
const list = [t("a"), t("b"), t("c")];

describe("music queue", () => {
  it("starts at the tapped song", () => {
    expect(currentTrack(startQueue(list, 1))?.name).toBe("b.mp3");
  });
  it("plays on and stops at the end when repeat is off", () => {
    let q = startQueue(list, 1, { repeat: "off" });
    q = advance(q, true)!;
    expect(currentTrack(q)?.name).toBe("c.mp3");
    expect(advance(q, true)).toBeNull();
    expect(currentTrack(advance(q, false)!)?.name).toBe("a.mp3");
  });
  it("repeat all wraps and repeat one stays", () => {
    const q = startQueue(list, 2, { repeat: "all" });
    expect(currentTrack(advance(q, true)!)?.name).toBe("a.mp3");
    expect(currentTrack(advance({ ...q, repeat: "one" }, true)!)?.name).toBe("c.mp3");
    expect(currentTrack(advance({ ...q, repeat: "one" }, false)!)?.name).toBe("a.mp3");
  });
  it("previous wraps to the last", () => {
    expect(currentTrack(back(startQueue(list, 0)))?.name).toBe("c.mp3");
  });
  it("shuffle keeps the current song first and visits every song once", () => {
    const q = setShuffle(startQueue(list, 1), true, () => 0.3);
    expect(currentTrack(q)?.name).toBe("b.mp3");
    expect([...q.order].sort()).toEqual([0, 1, 2]);
    const off = setShuffle(q, false);
    expect(currentTrack(off)?.name).toBe("b.mp3");
  });
  it("cycles repeat and cleans titles", () => {
    expect(nextRepeat("all")).toBe("one");
    expect(nextRepeat("one")).toBe("off");
    expect(nextRepeat("off")).toBe("all");
    expect(songTitle("My_song_name.mp3")).toBe("My song name");
  });
});
