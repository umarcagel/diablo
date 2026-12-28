import { describe, expect, it } from "vitest";
import { addTracks, cleanPlaylists, createPlaylist, deletePlaylist, moveTrack, removeTrack, renamePlaylist } from "../shared/playlists";

const t = (n: string) => ({ path: `Music/${n}.mp3`, name: `${n}.mp3` });
const now = new Date("2026-12-28T10:00:00Z");

describe("playlists", () => {
  it("creates without duplicates and names blank ones", () => {
    const l = createPlaylist([], "  Road   trip ", [t("a"), t("a"), t("b")], now);
    expect(l[0].name).toBe("Road trip");
    expect(l[0].tracks).toHaveLength(2);
    expect(createPlaylist([], "  ", [], now)[0].name).toBe("New playlist");
  });
  it("adds only new songs", () => {
    const l = createPlaylist([], "x", [t("a")], now);
    const r = addTracks(l, l[0].id, [t("a"), t("b")]);
    expect(r.added).toBe(1);
    expect(r.lists[0].tracks.map((x) => x.name)).toEqual(["a.mp3", "b.mp3"]);
  });
  it("moves, removes, renames, deletes", () => {
    let l = createPlaylist([], "x", [t("a"), t("b"), t("c")], now);
    const id = l[0].id;
    l = moveTrack(l, id, 0, 1);
    expect(l[0].tracks[1].name).toBe("a.mp3");
    expect(moveTrack(l, id, 0, -1)).toEqual(l);
    l = removeTrack(l, id, "Music/b.mp3");
    expect(l[0].tracks).toHaveLength(2);
    l = renamePlaylist(l, id, "Gym");
    expect(l[0].name).toBe("Gym");
    expect(deletePlaylist(l, id)).toEqual([]);
  });
  it("cleans bad data", () => {
    expect(cleanPlaylists("x")).toEqual([]);
    expect(cleanPlaylists([{ id: "1", name: "a", tracks: [{ path: "p", name: "n" }, 5] }])[0].tracks).toHaveLength(1);
  });
});
