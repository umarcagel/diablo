import { headIndexes, recentOf, rowLabels, sizeText, togglePin, cleanPins, albumRows, chunk, cleanModes, dateRows, dateTitle, defaultMode, groupByDate, groupByFolder, inAlbum, modeFor, nextMode } from "../shared/gallery-view";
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

const big = [{ ...f("p/Camera/a.jpg", at(2026, 11, 25, 9)), size: 5_000_000 }, { ...f("p/Camera/b.jpg", at(2026, 11, 25, 15)), size: 100 }, { ...f("p/Docs/c.pdf", at(2026, 11, 20)), size: 900_000_000 }];
ok(groupByFolder(big, { sort: "size" })[0].name === "Docs" && groupByFolder(big, { sort: "name" })[0].name === "Camera" && groupByFolder(big, { sort: "size", reverse: true })[0].name === "Camera", "folder order by size, name, reversed");
ok(groupByFolder(big, { pinned: ["p/Docs"] })[0].name === "Docs" && groupByFolder(big, { pinned: ["p/Docs"] })[0].pinned, "pinned first");
const al2 = groupByFolder(big, { now: at(2026, 11, 26) });
ok(al2.find((a) => a.name === "Camera")!.bytes === 5_000_100 && al2.find((a) => a.name === "Camera")!.fresh === 2 && al2.find((a) => a.name === "Docs")!.fresh === 0, "folder size and new files");
const dg = groupByDate(big, now, "size");
ok(dg[0].items[0].name === "a.jpg", "inside a day by size");
ok(groupByDate(big, now, "date", true)[0].title === "Dec 20", "reversed = oldest day first");
const rs = dateRows(groupByDate(big, now), 4);
ok(headIndexes(rs).length === 2 && rs[headIndexes(rs)[0]].type === "head" && (rs[0] as any).files.length === 2, "heading rows know their files");
ok(rowLabels(rs)[1] === "Dec 25" && rowLabels(rs).length === rs.length, "bubble labels follow headings");
ok(JSON.stringify(togglePin(["a"], "b")) === '["a","b"]' && togglePin(["a"], "a").length === 0 && cleanPins([1, "x"]).join() === "x", "pins");
ok(recentOf(big, 2).length === 2 && recentOf(big, 2)[0].name === "b.jpg", "recent files");
ok(sizeText(500) === "500 B" && sizeText(1536) === "1.5 KB" && sizeText(3.1 * 1024 ** 3) === "3.1 GB", `size text (${sizeText(3.1 * 1024 ** 3)})`);
process.exit(bad ? 1 : 0);
