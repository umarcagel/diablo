import { describe, expect, it } from "vitest";
import { dueForRefresh, sinceSeconds } from "../shared/index-policy";
import { folderRows, hiddenBy, isHidden, parseRules, setDirHidden, toggleWhatsApp, whatsappHidden } from "../shared/music-hide";

describe("hidden music folders", () => {
  it("WhatsApp is hidden until you say otherwise", () => {
    expect(parseRules(null)).toEqual(["~whatsapp"]);
    expect(parseRules([])).toEqual([]);
    expect(isHidden("Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Voice Notes", ["~whatsapp"])).toBe(true);
    expect(isHidden("WhatsApp/Media/WhatsApp Audio", ["~whatsapp"])).toBe(true);
    expect(isHidden("Music/Gospel", ["~whatsapp"])).toBe(false);
  });
  it("a folder rule hides the folder and what is inside, not its neighbours", () => {
    const r = ["Download/Sermons"];
    expect(hiddenBy("Download/Sermons", r)).toBe("Download/Sermons");
    expect(isHidden("Download/Sermons/2024", r)).toBe(true);
    expect(isHidden("Download/Sermons2", r)).toBe(false);
    expect(isHidden("Download", r)).toBe(false);
  });
  it("hides and shows one folder", () => {
    let r = setDirHidden(["~whatsapp"], "Music/Podcasts", true);
    expect(r).toEqual(["~whatsapp", "Music/Podcasts"]);
    r = setDirHidden(r, "Music/Podcasts/Ep1", false); // showing a folder inside a hidden one lifts the rule above it
    expect(r).toEqual(["~whatsapp"]);
    expect(toggleWhatsApp(r)).toEqual([]);
    expect(whatsappHidden(toggleWhatsApp(toggleWhatsApp(r)))).toBe(true);
  });
  it("lists folders with WhatsApp as one group", () => {
    const { rows, whatsapp } = folderRows([{ dir: "WhatsApp/Media/WhatsApp Audio", count: 900 }, { dir: "Music", count: 40 }, { dir: "Download", count: 7 }, { dir: "Android/media/com.whatsapp/WhatsApp/x", count: 100 }], ["~whatsapp", "Download"]);
    expect(whatsapp).toEqual({ count: 1000, folders: 2 });
    expect(rows.map((r) => [r.dir, r.hidden])).toEqual([["Music", false], ["Download", true]]);
  });
});
describe("when the file list is read again", () => {
  const H = 3_600_000;
  it("only after 6 hours, or when never", () => {
    expect(dueForRefresh(0, 10 * H)).toBe(true);
    expect(dueForRefresh(10 * H, 15 * H)).toBe(false);
    expect(dueForRefresh(10 * H, 17 * H)).toBe(true);
    expect(dueForRefresh(10 * H, 5 * H)).toBe(true); // the clock went back
  });
  it("looks back from the last check, or a day", () => {
    expect(sinceSeconds(0, 100 * H)).toBe((100 * H - 24 * H) / 1000);
    expect(sinceSeconds(50 * H, 100 * H)).toBe((50 * H - 60_000) / 1000);
  });
});
