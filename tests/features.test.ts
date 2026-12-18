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
if (bad) process.exit(1);
