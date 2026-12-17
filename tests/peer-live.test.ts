import { applyPoll, liveText } from "../shared/peer-live";

let bad = 0;
const check = (name: string, ok: boolean) => { if (!ok) bad++; console.log(`${ok ? "✓" : "✗"} ${name}`); };

const a = applyPoll(undefined, { ok: true, bat: 82, chg: true }, 1000);
check("online with battery and charging", liveText(a) === "Online · battery 82% · charging");
const b = applyPoll(a, { ok: true, bat: 80, chg: false }, 2000);
check("battery follows the newest answer", b.bat === 80 && !b.chg && liveText(b) === "Online · battery 80%");
const c = applyPoll(b, null, 3000);
check("offline keeps the last battery, labelled", !c.online && c.bat === 80 && /^Offline · battery 80% when last seen /.test(liveText(c) ?? ""));
check("a device that never answered is not found", liveText(applyPoll(undefined, null, 5)) === "Not found on this Wi-Fi");
check("no battery reported (desktop PC) is just online", liveText(applyPoll(undefined, { ok: true, bat: -1 }, 5)) === "Online");
check("an answer without battery keeps the old one", applyPoll(b, { ok: true }, 4000).bat === 80);
check("nothing known yet leaves the normal hint", liveText(undefined) === null);
if (bad) process.exit(1);
