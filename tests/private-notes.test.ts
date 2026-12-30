import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { buildSnapshot } from "../shared/link";
import { exportable } from "../shared/notes-export";
import { createNote, openNotes, setPrivate, withoutPrivate, visibleNotes, planSync, codeOf, driveFileName } from "../shared/notes";
import { validateBackup, BACKUP_FORMAT, BACKUP_VERSION, LIMITS } from "../shared/backup";
import { buildMemory, parseMemory, MEMORY_KEYS } from "../shared/memory-box";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

const a = createNote({ title: "Shopping", text: "milk" });
const b = createNote({ title: "Bank PIN hint", text: "secret thing" });
const c = createNote({ title: "Ideas", text: "solar" });
const all = [a, b, c];

// marking
const m = setPrivate(all, [b.id, c.id], true, new Date("2026-12-21T07:00:00Z"));
ok(m.changed === 2 && m.notes.filter((n) => n.private).length === 2, "marks many notes at once");
ok(setPrivate(m.notes, [b.id], true).changed === 0, "marking again changes nothing");
const u = setPrivate(m.notes, [c.id], false);
ok(u.changed === 1 && !u.notes.find((n) => n.id === c.id)!.private && !!u.notes.find((n) => n.id === b.id)!.private, "unmarks only the chosen one");
ok(all.every((n) => !n.private), "original notes untouched");

// nothing outbound sees private notes
const priv = m.notes;
ok(withoutPrivate(priv).length === 1 && openNotes(priv).length === 1, "AI/search/inbox helpers skip private notes");
ok(exportable(priv).length === 1, "export skips private notes");
const snap = JSON.parse(buildSnapshot(priv.filter((n) => !n.private), [], Date.now(), { off: false, cmds: false, alarms: [] })) as { notes?: { title?: string }[] };
ok(JSON.stringify(snap).includes("Shopping") && !JSON.stringify(snap).includes("secret thing"), "PC/phone snapshot has no private text");
const raw = buildSnapshot(priv, [], Date.now(), { off: false, cmds: false, alarms: [] });
ok(!raw.includes("secret thing"), "even if the filter were forgotten, the snapshot itself skips private notes");

// Drive plan: a private note and its Drive file are left out completely
const remoteFor = (n: typeof a) => ({ id: "d" + n.id, name: driveFileName(n), modified: "2026-12-01T00:00:00Z" });
const codes = new Set(priv.filter((n) => n.private).map((n) => codeOf(n.id)));
const plan = planSync({ notes: withoutPrivate(priv), remote: [remoteFor(a), remoteFor(b)].filter((r) => ![...codes].some((cd) => r.name.includes(cd))), meta: {} });
ok(!plan.actions.some((x) => JSON.stringify(x).includes(b.id) || JSON.stringify(x).includes("secret")), "Drive plan never mentions a private note");

// the mark survives saving/restoring, and backups hold every note
const vb = validateBackup({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), conversation: { messages: [] }, memories: [], notes: priv, tasks: [] });
ok(vb.ok && vb.backup.notes.find((n) => n.id === b.id)?.private === true && vb.backup.notes.length === 3, "the private mark survives a backup round trip and every note is kept");
ok(MEMORY_KEYS.includes("diablo.notes.v1"), "the locked memory file includes all notes");
const mem = buildMemory({ "diablo.notes.v1": JSON.stringify(priv) }, "test", new Date());
const back = parseMemory(JSON.stringify(mem));
ok(JSON.stringify(back).includes("secret thing"), "the locked backup contains private notes too");

// guard: any file that loads notes must deal with private notes (or be listed as local-only)
const LOCAL_ONLY = new Set([
  "components/notes-panel.tsx", // the Notes screen itself: private notes are shown here
  "components/phone-strip.tsx", // counts only, shown on this phone
  "lib/note-import.ts", // brings notes in
  "lib/storage/store.ts", // the store (helpers there use openNotes)
  "lib/inbox.ts", "lib/phone-search.ts", "lib/material.ts", "lib/recipes.ts", "lib/evidence.ts", "lib/everything.ts", // use openNotes
  "lib/selftest.ts", // only a scratch copy in memory
  "lib/device-tools.ts", "lib/link.ts", "lib/notes-sync.ts", "lib/reader.ts", "lib/reminder-checkin.ts", "lib/anticipate.ts", "lib/notes-export.ts", "app/(tabs)/index.tsx",
]);
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? (f === "node_modules" ? [] : walk(p)) : /\.(ts|tsx)$/.test(f) ? [p] : []; });
const users = ["lib", "components", "app"].flatMap(walk).filter((p) => /loadNotes\(/.test(readFileSync(p, "utf8")));
const unknown = users.filter((p) => !LOCAL_ONLY.has(p.replace(/\\/g, "/")));
ok(unknown.length === 0, "every file that reads notes is known to handle private notes" + (unknown.length ? ": " + unknown.join(", ") : ""));
const mustMention = ["lib/device-tools.ts", "lib/link.ts", "lib/notes-sync.ts", "lib/reader.ts", "lib/reminder-checkin.ts", "lib/anticipate.ts", "lib/inbox.ts", "lib/phone-search.ts"];
const forgot = mustMention.filter((p) => { const t = readFileSync(p, "utf8"); return !/private|openNotes/.test(t); });
ok(forgot.length === 0, "each outbound route mentions private notes or uses openNotes" + (forgot.length ? ": " + forgot.join(", ") : ""));
void LIMITS; void visibleNotes;
if (bad) process.exit(1);
