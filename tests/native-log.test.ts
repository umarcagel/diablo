import { parseNativeLog } from "../shared/native-log";
let bad = 0;
const t = (n: string, ok: boolean) => { if (!ok) { bad++; console.log("✗ " + n); } };
const r = parseNativeLog(JSON.stringify([{ at: 1700000000000, tool: "Xfer", cat: "file", ok: false, summary: "Stopped", size: 5, who: "PC" }, { summary: "" }, null, { summary: "x", cat: "bogus" }]));
t("two kept", r.length === 2);
t("fields", r[0].ok === false && r[0].cat === "file" && r[0].size === 5 && r[0].who === "PC" && r[0].where === "device");
t("bad cat dropped", r[1].cat === undefined && r[1].ok === true);
t("garbage", parseNativeLog("nope").length === 0 && parseNativeLog("{}").length === 0);
if (!bad) console.log("✓ native-log");
