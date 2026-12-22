// A panel the main screen opens with onClose must still accept it. (Guards against a new file replacing an old panel of the same name.)
import { readFileSync } from "node:fs";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
const index = readFileSync("app/(tabs)/index.tsx", "utf8");
const imports = [...index.matchAll(/import \{([^}]+)\} from "@\/components\/([a-z0-9-]+)";/g)].flatMap((m) => m[1].split(",").map((n) => ({ name: n.trim().replace(/^type /, ""), file: `components/${m[2]}.tsx` })));
let checked = 0;
for (const { name, file } of imports) {
  if (!name || !new RegExp(`<${name}\\b[^>]*?onClose=`, "s").test(index)) continue;
  checked++;
  let src = ""; try { src = readFileSync(file, "utf8"); } catch { /* not a tsx file */ continue; }
  ok(src.includes(`export function ${name}`) || src.includes(`export const ${name}`), `${name} is exported from ${file}`);
  ok(src.includes("onClose"), `${name} accepts onClose`);
}
ok(checked > 5, `checked ${checked} panels`);
if (bad) process.exit(1);
