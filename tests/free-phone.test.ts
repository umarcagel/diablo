import { DEFAULT_MIN_MB, daysLeft, dueForPurge, offers, parseGone, type Backed, type Gone } from "../shared/free-phone";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
const DAY = 86400000, MB = 1048576, now = 100 * DAY;
const b = (n: string, mb: number): Backed => ({ r: "/sd/DCIM/Camera/" + n, s: mb * MB, n, t: 1, p: "C:\\pc\\" + n });
const files: Record<string, { size: number; modified: number }> = {
  "/sd/DCIM/Camera/big.mp4": { size: 300 * MB, modified: now - 10 * DAY },
  "/sd/DCIM/Camera/small.mp4": { size: 20 * MB, modified: now - 10 * DAY },
  "/sd/DCIM/Camera/new.mp4": { size: 400 * MB, modified: now - 1 * DAY },
  "/sd/DCIM/Camera/changed.mp4": { size: 999, modified: now - 10 * DAY },
  "/sd/DCIM/Camera/kept.mp4": { size: 500 * MB, modified: now - 10 * DAY },
  "/sd/DCIM/Camera/pic.jpg": { size: 500 * MB, modified: now - 10 * DAY },
};
const backed = [b("big.mp4", 300), b("small.mp4", 20), b("new.mp4", 400), b("changed.mp4", 250), b("kept.mp4", 500), b("pic.jpg", 500), b("gone.mp4", 800)];
const o = offers(backed, (p) => files[p] ?? null, { minBytes: DEFAULT_MIN_MB * MB, now, keep: ["/sd/DCIM/Camera/kept.mp4"] });
ok(o.length === 1 && o[0].name === "big.mp4", "only the big, old, unchanged, not-kept video that is still on the phone is offered");
ok(offers(backed, (p) => files[p] ?? null, { minBytes: 10 * MB, now, keep: [] }).some((x) => x.name === "small.mp4"), "the size limit can be changed");
ok(!o.some((x) => x.name === "small.mp4" || x.name === "new.mp4" || x.name === "pic.jpg" || x.name === "changed.mp4" || x.name === "gone.mp4"), "small, very recent, pictures, changed and missing files are never offered");
const g: Gone = { id: "1", path: "/p", name: "a.mp4", size: 1, pcName: "PC", pcPath: "x", at: now - 3 * DAY, recycled: "r1", thumb: "", purged: false };
ok(daysLeft(g, now) === 4, "7-day recycle countdown");
ok(dueForPurge([g, { ...g, id: "2", at: now - 8 * DAY }, { ...g, id: "3", at: now - 9 * DAY, purged: true }], now).map((x) => x.id).join() === "2", "only unpurged items older than 7 days are cleared");
ok(parseGone("x").length === 0 && parseGone(JSON.stringify([g]))[0].recycled === "r1", "list loads back");
if (bad) process.exit(1);
