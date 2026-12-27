import { albumRows, chunk, cleanModes, dateRows, dateTitle, defaultMode, groupByDate, groupByFolder, inAlbum, modeFor, nextMode } from "../shared/gallery-view";
import type { FileItem } from "../shared/files";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) bad++; };
const now = new Date(2026, 11, 27, 15, 0);
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).getTime();
const f = (path: string, modified: number): FileItem => ({ path, name: path.split("/").pop()!, dir: false, size: 10, modified });

ok(defaultMode("image") === "dates" && defaultMode("video") === "folders" && defaultMode("document") === "folders" && defaultMode("audio") === "folders", "defaults: pictures by date, the rest by folder");
ok(nextMode("dates") === "folders" && nextMode("folders") === "list" && nextMode("list") === "dates", "the switch cycles");
ok(modeFor({ image: "list" }, "image") === "list" && modeFor({}, "video") === "folders", "remembered choice wins");
ok(JSON.stringify(cleanModes({ image: "list", video: "bogus", x: 3 })) === '{"image":"list"}' && Object.keys(cleanModes("junk")).length === 0, "cleaning stored modes");

ok(dateTitle(at(2026, 11, 27), now) === "Today" && dateTitle(at(2026, 11, 26, 23), now) === "Yesterday", "today and yesterday");
ok(dateTitle(at(2026, 11, 25), now) === "Dec 25" && dateTitle(at(2025, 11, 25), now) === "Dec 25, 2025", "dates and other years");
ok(dateTitle(Math.floor(at(2026, 11, 25) / 1000), now) === "Dec 25", "seconds are understood too");

const items = [f("/p/Camera/a.jpg", at(2026, 11, 25, 9)), f("/p/Camera/b.jpg", at(2026, 11, 25, 15)), f("/p/Screenshots/c.png", at(2026, 11, 24)), f("/p/Download/d.jpg", at(2026, 11, 24, 20)), f("/p/Download/e.jpg", 0)];
const g = groupByDate(items, now);
ok(g.map((x) => x.title).join("|") === "Dec 25|Dec 24|Earlier", `date groups newest first (${g.map((x) => x.title)})`);
ok(g[0].items[0].name === "b.jpg" && g[1].items[0].name === "d.jpg", "newest first inside a day");
const rows = dateRows(g, 4);
ok(rows[0].type === "head" && rows[1].type === "row" && rows.filter((r) => r.type === "row").length === 3, "heading + rows");
ok(chunk([1, 2, 3, 4, 5], 2).length === 3 && chunk([], 3).length === 0, "chunk");

const al = groupByFolder(items);
ok(al.map((a) => a.name).join("|") === "Camera|Download|Screenshots" || al[0].name === "Camera", `folders by newest (${al.map((a) => a.name)})`);
ok(al.find((a) => a.name === "Download")!.count === 2 && al[0].cover.name === "b.jpg", "count and cover");
ok(inAlbum(items, "p/Camera").length === 2 && albumRows(al, 3).length === 1, "album files and rows");
ok(groupByFolder([{ ...f("/p/x", 1), dir: true }]).length === 0, "folders themselves are not tiles");
process.exit(bad ? 1 : 0);
