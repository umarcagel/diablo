import { FEATURES, aboutLines, whatCanYouDo } from "../shared/features";
import { SKILLS } from "../shared/skills";
import { TOOLS } from "../shared/agent-tools";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

const covered = new Set(FEATURES.flatMap((f) => f.covers));
for (const s of SKILLS) ok(covered.has("skill:" + s.id), `skill "${s.id}" is in desktop/src/features.json (add covers: ["skill:${s.id}"])`);
for (const c of covered) if (c.startsWith("skill:")) ok(SKILLS.some((s) => "skill:" + s.id === c), `features.json names a real skill: ${c}`);
for (const n of ["share_to_phone", "share_text_to_phone", "ring_other_phone", "pc_do"]) ok(covered.has("tool:" + n) && TOOLS.some((t) => t.name === n), `link tool ${n} is listed and exists`);
ok(new Set(FEATURES.map((f) => f.id)).size === FEATURES.length, "feature ids are unique");

const a = aboutLines({ here: "phone", paired: true });
ok(a.length <= 10 && a.every((l) => l.length <= 1000), "the AI text fits its limits (" + a.length + " lines)");
const all = a.join("\n");
ok(/ABOUT DIABLO/.test(all) && /Windows PC/.test(all) && /Tell the PC what to do/.test(all) && /Your phones/.test(all), "the AI is told about the PC and the link");
ok(/No device is paired/.test(aboutLines({ here: "phone", paired: false }).join("\n")), "says so when nothing is paired");
ok(/On this phone/.test(whatCanYouDo("phone")) && /On your Windows PC/.test(whatCanYouDo("phone")), "what-can-you-do covers both devices");
import { readFileSync } from "node:fs";
// Every screen in the menu must be known to the AI: a menu item that is not listed in desktop/src/features.json ("menu:<id>") fails here.
const src = readFileSync("app/(tabs)/index.tsx", "utf8");
const union = /type MenuItem = ([^;]+);/.exec(src)?.[1] ?? "";
const menuIds = [...union.matchAll(/"([a-z]+)"/g)].map((m) => m[1]);
ok(menuIds.length >= 25, "found the menu items (" + menuIds.length + ")");
for (const id of menuIds) ok(covered.has("menu:" + id), `menu screen "${id}" is in desktop/src/features.json (add "menu:${id}" to a feature's covers)`);
for (const here of ["phone", "pc"] as const) for (const paired of [true, false]) {
  const t = aboutLines({ here, paired });
  ok(t.length <= 10 && t.every((l) => l.length <= 1000), `${here}/${paired ? "paired" : "alone"}: the AI text fits (${t.length} lines)`);
  ok(/paired right now/.test(t.join("\n")), `${here}/${paired ? "paired" : "alone"}: it still says whether a device is paired`);
}
const ph = aboutLines({ here: "phone", paired: true }).join("\n");
ok(/not real code/.test(ph) && /Taught skills/.test(ph) && /Never report the result of a test/.test(ph), "the AI knows about skill scripts (and that they are not real code) and never invents test results");
ok(FEATURES.every((f) => f.says.length > 10 && f.covers !== undefined), "every feature has text and covers");
if (bad) process.exit(1);
