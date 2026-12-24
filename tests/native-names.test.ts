// Every native function the app calls by name must exist in one of the native modules (this once failed silently for Wi-Fi devices).
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
let bad = 0;
const ok = (c: boolean, m: string) => { if (!c) { bad++; console.log("✗", m); } };
const walk = (d: string, out: string[] = []): string[] => {
  for (const n of readdirSync(d)) {
    if (n === "node_modules" || n === ".git" || n === "android" && d === ".") continue;
    const f = join(d, n); const st = statSync(f);
    if (st.isDirectory()) walk(f, out); else out.push(f);
  }
  return out;
};
const kt = walk("modules").filter((f) => f.endsWith(".kt")).map((f) => readFileSync(f, "utf8")).join("\n");
const defined = new Set([...kt.matchAll(/(?:Async)?Function\("([A-Za-z0-9_]+)"\)/g)].map((m) => m[1]));
const src = ["lib", "components", "app", "shared"].flatMap((d) => walk(d)).filter((f) => /\.tsx?$/.test(f));
const called = new Set<string>();
for (const f of src) for (const m of readFileSync(f, "utf8").matchAll(/callAsync\("([A-Za-z0-9_]+)"/g)) called.add(m[1]);
ok(defined.size > 20, "found native functions");
for (const n of called) ok(defined.has(n), `callAsync("${n}") has no native function`);
const pc = readFileSync("lib/phone-control.ts", "utf8");
ok(/nativeLink\(\)/.test(pc.slice(pc.indexOf("export function nativeFor"), pc.indexOf("export function nativeFor") + 300)), "nativeFor searches DiabloLink");
process.exit(bad ? 1 : 0);
