// Two files must never write different kinds of data under one storage key. (3.46–3.53: lib/usage.ts, the AI request
// counter, and lib/screen-use.ts, the screen-use list, both used "diablo.usage.v1" and corrupted each other, which made
// every AI chat fail with "Cannot read property 'k' of null".)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { cleanEvents, recordUse, usuals } from "../shared/usage";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? (n === "node_modules" ? [] : walk(p)) : /\.(ts|tsx)$/.test(n) ? [p] : []; });
const found = new Map<string, string[]>();
for (const f of [...walk("lib"), ...walk("shared"), ...walk("app"), ...walk("components")]) {
  for (const m of readFileSync(f, "utf8").matchAll(/const [A-Za-z_]+\s*(?::\s*string)?\s*=\s*"(diablo\.[A-Za-z0-9._-]+)"/g)) found.set(m[1], [...(found.get(m[1]) ?? []), f]);
}
// The same data deliberately read by two files (checked by hand).
const SAME_DATA = new Set(["diablo.shortcuts.v1", "diablo.habits.events.v1", "diablo.personal.v1", "diablo.chats.index.v1", "diablo.lessons.v1"]);
const clash = [...found].filter(([k, files]) => new Set(files).size > 1 && !SAME_DATA.has(k));
ok(clash.length === 0, "no storage key is shared by two files by accident" + (clash.length ? ": " + clash.map(([k, f]) => `${k} (${f.join(", ")})`).join("; ") : ""));

// A list damaged by the old clash (holes turned into null) is repaired and never crashes anything.
const damaged = JSON.parse(JSON.stringify([...Array(5)].map((_, i) => (i === 3 ? { k: "notes", at: 1, min: 600 } : undefined)).map((x) => x ?? null)));
ok(cleanEvents(damaged).length === 1 && cleanEvents(null).length === 0 && cleanEvents({ a: 1 }).length === 0 && cleanEvents([1, "x", { k: 1 }]).length === 0, "damaged lists are cleaned");
ok(Array.isArray(usuals(damaged)), "usuals survives null entries");
ok(recordUse(damaged, "notes", new Date()).every((e) => e && typeof e.k === "string"), "recordUse repairs null entries");
process.exit(bad ? 1 : 0);
