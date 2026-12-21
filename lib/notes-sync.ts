/**
 * Two-way notes sync with Google Drive (folder "Diablo Notes"), through the Google connection the person already set up.
 * It uses only actions the connection already has (search, read, upload, trash), so nothing needs to be re-installed.
 * The decisions live in shared/notes.ts (planSync); this file carries them out, one step at a time.
 */
import { toBase64, utf8 } from "../shared/zip";
import { codeOf, withoutPrivate, contentHash, DRIVE_FOLDER, driveFileName, fileTextToNote, idFromCode, noteToFileText, parseFileName, planSync, resolveBoth, trashNote, createNote, type RemoteFile, type SyncMeta, type SyncMetaMap } from "../shared/notes";
import type { NoteItem } from "../shared/backup";
import { logActivity } from "./activity";
import { loadNbState, loadNotes, notebookByName, purgeOldBin, saveNotes, type KV } from "./storage/store";

export type GoogleFn = (action: string, params: Record<string, unknown>) => Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }>;
export type SyncDeps = { kv: KV; google: GoogleFn; now?: () => Date; connected?: () => Promise<boolean>; maxCalls?: number };

const META = "diablo.notes.sync.meta";
const ON = "diablo.notes.sync.on";
const LAST = "diablo.notes.sync.last";

export type SyncResult = {
  ok: boolean;
  skipped?: "off" | "not-connected";
  error?: string;
  pushed: number;
  pulled: number;
  imported: number;
  conflicts: number;
  binned: number;
  skippedDeletes: number;
  pending: number;
  problems: string[];
  at: string;
};

const empty = (at: string): SyncResult => ({ ok: true, pushed: 0, pulled: 0, imported: 0, conflicts: 0, binned: 0, skippedDeletes: 0, pending: 0, problems: [], at });

export async function notesSyncEnabled(kv: Pick<KV, "getItem">): Promise<boolean> {
  try {
    return (await kv.getItem(ON)) !== "0";
  } catch {
    return true;
  }
}
export async function setNotesSync(kv: Pick<KV, "setItem">, on: boolean): Promise<void> {
  await kv.setItem(ON, on ? "1" : "0").catch(() => {});
}
export async function lastNotesSync(kv: Pick<KV, "getItem">): Promise<SyncResult | null> {
  try {
    const raw = await kv.getItem(LAST);
    return raw ? (JSON.parse(raw) as SyncResult) : null;
  } catch {
    return null;
  }
}

async function loadMeta(kv: KV): Promise<SyncMetaMap> {
  try {
    const raw = await kv.getItem(META);
    const v = raw ? JSON.parse(raw) : {};
    return v && typeof v === "object" && !Array.isArray(v) ? (v as SyncMetaMap) : {};
  } catch {
    return {};
  }
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const asRemote = (v: unknown): RemoteFile | null => {
  const o = v as Record<string, unknown>;
  return o && typeof o.id === "string" && typeof o.name === "string" ? { id: o.id, name: o.name, modified: str(o.modified) || new Date(0).toISOString() } : null;
};

let running: Promise<SyncResult> | null = null;

/** Runs one sync. A second call while one is running waits for the same result. */
export function syncNotes(deps: SyncDeps): Promise<SyncResult> {
  if (!running) running = run(deps).then(logSync).finally(() => (running = null));
  return running;
}

/** One line in the activity log per sync that did something or failed (a quiet sync with nothing to do is not noise). */
function logSync(r: SyncResult): SyncResult {
  if (r.skipped) return r;
  const moved = r.pushed + r.pulled + r.imported + r.binned;
  if (r.ok && !moved && !r.conflicts) return r;
  void logActivity({ tool: "sync", cat: "sync", ok: r.ok, summary: r.ok ? `Synced notes with Google Drive: ${r.pushed} sent, ${r.pulled} received${r.imported ? `, ${r.imported} new` : ""}${r.conflicts ? `, ${r.conflicts} kept both copies` : ""}` : `Could not sync notes with Google Drive${r.error ? `: ${r.error}` : ""}` });
  return r;
}

async function run(deps: SyncDeps): Promise<SyncResult> {
  const { kv, google } = deps;
  const now = () => (deps.now ? deps.now() : new Date());
  const res = empty(now().toISOString());
  if (!(await notesSyncEnabled(kv))) return { ...res, skipped: "off" };
  if (deps.connected && !(await deps.connected())) return { ...res, skipped: "not-connected" };

  let calls = 0;
  const maxCalls = deps.maxCalls ?? 60;
  const call: GoogleFn = async (a, p) => {
    calls += 1;
    return google(a, p);
  };

  const found = await call("drive.search", { query: "Diablo", limit: 200 });
  if (!found.ok) {
    const out = { ...res, ok: false, error: found.error };
    await kv.setItem(LAST, JSON.stringify(out)).catch(() => {});
    return out;
  }
  const remote = ((found.data.items as unknown[]) ?? []).map(asRemote).filter((r): r is RemoteFile => r !== null);

  await purgeOldBin(kv);
  const meta = await loadMeta(kv);
  // Private notes never go to Drive: leave them (and any Drive file that belongs to one) out of the plan completely.
  const allNotes = await loadNotes(kv);
  const privateCodes = new Set(allNotes.filter((n) => n.private).map((n) => codeOf(n.id)));
  const plan = planSync({
    notes: withoutPrivate(allNotes),
    remote: remote.filter((r) => !privateCodes.has(parseFileName(r.name)?.code ?? "")),
    meta: Object.fromEntries(Object.entries(meta).filter(([id]) => !allNotes.some((n) => n.id === id && n.private))),
  });
  res.skippedDeletes = plan.skippedDeletes;

  /** Changes one note on the phone without disturbing edits made while syncing. */
  const mutate = async (fn: (notes: NoteItem[]) => NoteItem[]) => saveNotes(kv, fn(await loadNotes(kv)));
  const findNote = async (id: string) => (await loadNotes(kv)).find((n) => n.id === id) ?? null;
  const setMeta = (id: string, note: Pick<NoteItem, "title" | "text"> & { notebook?: string; tags?: string[] }, file: { id: string; name: string; modified: string }) => {
    const m: SyncMeta = { syncedAt: now().toISOString(), remoteModified: file.modified, driveId: file.id, name: file.name, hash: contentHash(note) };
    meta[id] = m;
  };
  const read = async (r: RemoteFile) => {
    const got = await call("drive.read", { id: r.id });
    if (!got.ok) throw new Error(got.error);
    if (typeof got.data.text !== "string") throw new Error(str(got.data.error) || "That file could not be read as text.");
    return fileTextToNote(got.data.text, parseFileName(r.name)?.title ?? "Untitled");
  };
  const push = async (note: NoteItem, oldDriveId?: string) => {
    if (oldDriveId) await call("drive.trash", { id: oldDriveId }); // the title changed, so the file gets a new name
    const name = driveFileName(note);
    const nb = await loadNbState(kv);
    const nbName = note.notebook ? nb.notebooks.find((x) => x.id === note.notebook)?.name : undefined;
    const up = await call("drive.upload", { name, base64: toBase64(utf8(noteToFileText(note, { notebook: nbName, tags: note.tags }))), folder: DRIVE_FOLDER, mime: "text/plain", replace: true });
    if (!up.ok) throw new Error(up.error);
    const f = asRemote(up.data);
    if (!f) throw new Error("Drive gave an unexpected answer.");
    setMeta(note.id, note, { ...f, modified: f.modified });
  };
  type Doc = { title: string; text: string; notebook?: string; tags?: string[] };
  /** Where the Drive file says the note lives. A file without that line leaves the phone's notebook and tags alone. */
  const placement = async (doc: Doc): Promise<{ notebook?: string; tags?: string[] }> => ({
    ...(doc.notebook ? { notebook: (await notebookByName(kv, doc.notebook)) ?? undefined } : {}),
    ...(doc.tags ? { tags: doc.tags } : {}),
  });
  const applyRemote = async (id: string, doc: Doc, r: RemoteFile) => {
    const place = await placement(doc);
    await mutate((all) => all.map((n) => {
      if (n.id !== id) return n;
      const next: NoteItem = { ...n, title: doc.title, text: doc.text, updatedAt: r.modified, ...place };
      delete next.deletedAt;
      return next;
    }));
    setMeta(id, (await findNote(id)) ?? doc, r);
  };

  let i = 0;
  for (; i < plan.actions.length; i++) {
    if (calls >= maxCalls) break;
    const a = plan.actions[i];
    try {
      if (a.kind === "push") {
        const n = await findNote(a.noteId);
        if (n && !n.deletedAt) {
          await push(n, a.oldDriveId);
          res.pushed++;
        }
      } else if (a.kind === "pull") {
        const doc = await read(a.remote);
        await applyRemote(a.noteId, doc, a.remote);
        res.pulled++;
      } else if (a.kind === "record") {
        const n = await findNote(a.noteId);
        if (n) setMeta(a.noteId, n, a.remote);
      } else if (a.kind === "merge") {
        const n = await findNote(a.noteId);
        if (!n) continue;
        const doc = await read(a.remote);
        const r = resolveBoth(n, doc, a.remote.modified, now());
        if (r.kind === "same") {
          setMeta(n.id, n, a.remote);
        } else {
          await mutate((all) => [...all, r.copy]);
          res.conflicts++;
          if (r.kind === "remote-wins") {
            await applyRemote(n.id, doc, a.remote);
            res.pulled++;
          } else {
            await push(n, a.remote.name === driveFileName(n) ? undefined : a.remote.id);
            res.pushed++;
          }
        }
      } else if (a.kind === "import") {
        const parsed = parseFileName(a.remote.name)!;
        const doc = await read(a.remote);
        const base = createNote({ title: doc.title, text: doc.text, ...(await placement(doc)) }, new Date(a.remote.modified));
        const note: NoteItem = parsed.code && !a.originalIsHandMade ? { ...base, id: idFromCode(parsed.code) } : base;
        if (!note.text && !note.title) continue;
        await mutate((all) => (all.some((n) => n.id === note.id) ? all : [...all, note]));
        if (a.originalIsHandMade) {
          await push(note);
          await call("drive.trash", { id: a.remote.id }); // the coded copy replaces it, the original stays in the Drive trash
        } else {
          setMeta(note.id, note, a.remote);
        }
        res.imported++;
      } else if (a.kind === "trash-remote") {
        await call("drive.trash", { id: a.driveId });
        delete meta[a.noteId];
      } else if (a.kind === "bin-local") {
        await mutate((all) => all.map((n) => (n.id === a.noteId ? trashNote(n, now()) : n)));
        delete meta[a.noteId];
        res.binned++;
      }
    } catch (e) {
      res.problems.push(e instanceof Error ? e.message : "A note could not be synced.");
      if (res.problems.length >= 5) break;
    }
  }
  res.pending = Math.max(0, plan.actions.length - i);

  const ids = new Set((await loadNotes(kv)).map((n) => n.id));
  for (const id of Object.keys(meta)) if (!ids.has(id)) delete meta[id];
  await kv.setItem(META, JSON.stringify(meta)).catch(() => {});
  res.ok = res.problems.length === 0;
  if (!res.ok) res.error = res.problems[0];
  await kv.setItem(LAST, JSON.stringify(res)).catch(() => {});
  return res;
}

/** A short line for the screen: when it last synced and whether anything needs attention. */
export function syncStatusLine(r: SyncResult | null, now: Date = new Date()): string {
  if (!r) return "Not synced yet";
  if (r.skipped === "off") return "Drive sync is off";
  if (r.skipped === "not-connected") return "Connect Google (Menu, Google & backups) to sync";
  if (!r.ok) return `Last sync had a problem: ${r.error ?? "unknown"}`;
  const mins = Math.max(0, Math.round((now.getTime() - Date.parse(r.at)) / 60000));
  const when = mins < 1 ? "just now" : mins < 60 ? `${mins} min ago` : mins < 1440 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} d ago`;
  const extra = [r.conflicts ? `${r.conflicts} conflict copy kept` : "", r.skippedDeletes ? `${r.skippedDeletes} notes missing in Drive, kept` : "", r.pending ? `${r.pending} still waiting` : ""].filter(Boolean).join(", ");
  return `Synced ${when}${extra ? ` · ${extra}` : ""}`;
}

