/** Notebooks, stacks, tags, shortcuts, links and the Home page. Pure and tested; storage is in lib/notebooks.ts. */
import type { NoteItem } from "./backup";
import { isDeleted, lastChanged, noteTitle } from "./notes";

export type Notebook = { id: string; name: string; stack?: string; createdAt: string };
export type Shortcut = { kind: "note" | "notebook" | "tag"; ref: string };
export type NbState = { notebooks: Notebook[]; defaultId: string; shortcuts: Shortcut[]; scratch: string };

export const DEFAULT_NB_ID = "nb-default";
export const DEFAULT_NB_NAME = "My notes";
export const MAX_NOTEBOOKS = 200;

const clip = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function emptyState(now = new Date()): NbState {
  return { notebooks: [{ id: DEFAULT_NB_ID, name: DEFAULT_NB_NAME, createdAt: now.toISOString() }], defaultId: DEFAULT_NB_ID, shortcuts: [], scratch: "" };
}

/** Reads what was saved, and always leaves a default notebook in place. */
export function parseState(raw: unknown, now = new Date()): NbState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const notebooks: Notebook[] = [];
  if (Array.isArray(r.notebooks)) {
    for (const n of r.notebooks) {
      if (!n || typeof n !== "object") continue;
      const o = n as Record<string, unknown>;
      if (typeof o.id !== "string" || typeof o.name !== "string" || !o.name.trim()) continue;
      if (notebooks.some((x) => x.id === o.id)) continue;
      notebooks.push({ id: o.id, name: clip(o.name, 60), ...(typeof o.stack === "string" && o.stack.trim() ? { stack: clip(o.stack, 60) } : {}), createdAt: typeof o.createdAt === "string" ? o.createdAt : now.toISOString() });
    }
  }
  if (!notebooks.length) return { ...emptyState(now), shortcuts: parseShortcuts(r.shortcuts), scratch: typeof r.scratch === "string" ? r.scratch.slice(0, 5000) : "" };
  const defaultId = typeof r.defaultId === "string" && notebooks.some((n) => n.id === r.defaultId) ? r.defaultId : notebooks[0].id;
  return { notebooks, defaultId, shortcuts: parseShortcuts(r.shortcuts), scratch: typeof r.scratch === "string" ? r.scratch.slice(0, 5000) : "" };
}

function parseShortcuts(raw: unknown): Shortcut[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is Shortcut => !!s && typeof s === "object" && ["note", "notebook", "tag"].includes((s as Shortcut).kind) && typeof (s as Shortcut).ref === "string")
    .slice(0, 50);
}

export function newNotebookId(random: () => number = Math.random): string {
  return `nb-${Math.floor(random() * 36 ** 6).toString(36).padStart(6, "0")}`;
}

export function addNotebook(s: NbState, name: string, stack?: string, now = new Date(), id = newNotebookId()): { state: NbState; notebook: Notebook | null } {
  const nm = clip(name, 60);
  if (!nm || s.notebooks.length >= MAX_NOTEBOOKS) return { state: s, notebook: null };
  const found = s.notebooks.find((n) => same(n.name, nm));
  if (found) return { state: s, notebook: found };
  const nb: Notebook = { id, name: nm, createdAt: now.toISOString(), ...(stack && stack.trim() ? { stack: clip(stack, 60) } : {}) };
  return { state: { ...s, notebooks: [...s.notebooks, nb] }, notebook: nb };
}

export const renameNotebook = (s: NbState, id: string, name: string): NbState => {
  const nm = clip(name, 60);
  if (!nm || s.notebooks.some((n) => n.id !== id && same(n.name, nm))) return s;
  return { ...s, notebooks: s.notebooks.map((n) => (n.id === id ? { ...n, name: nm } : n)) };
};

export const setStack = (s: NbState, id: string, stack: string): NbState => ({
  ...s,
  notebooks: s.notebooks.map((n) => {
    if (n.id !== id) return n;
    const { stack: _old, ...rest } = n;
    return stack.trim() ? { ...rest, stack: clip(stack, 60) } : rest;
  }),
});

export const setDefaultNotebook = (s: NbState, id: string): NbState => (s.notebooks.some((n) => n.id === id) ? { ...s, defaultId: id } : s);

/** The default notebook cannot be deleted. The notes that were in it are the caller's to move (see moveOut). */
export function deleteNotebook(s: NbState, id: string): NbState {
  if (id === s.defaultId || !s.notebooks.some((n) => n.id === id)) return s;
  return { ...s, notebooks: s.notebooks.filter((n) => n.id !== id), shortcuts: s.shortcuts.filter((x) => !(x.kind === "notebook" && x.ref === id)) };
}

/** Notes of a deleted notebook go to the default one. */
export function moveOut(notes: NoteItem[], from: string): NoteItem[] {
  return notes.map((n) => {
    if (n.notebook !== from) return n;
    const { notebook: _nb, ...rest } = n;
    return rest;
  });
}

export const notebookIdOf = (n: Pick<NoteItem, "notebook">, s: NbState): string => (n.notebook && s.notebooks.some((x) => x.id === n.notebook) ? n.notebook : s.defaultId);

export function notebookCounts(notes: NoteItem[], s: NbState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const nb of s.notebooks) out[nb.id] = 0;
  for (const n of notes) if (!isDeleted(n)) out[notebookIdOf(n, s)]++;
  return out;
}

/** Notebooks grouped by stack. Notebooks without a stack come first, then each stack A to Z. */
export function stacked(s: NbState): { stack: string | null; notebooks: Notebook[] }[] {
  const by = (a: Notebook, b: Notebook) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  const loose = s.notebooks.filter((n) => !n.stack).sort(by);
  const names = [...new Set(s.notebooks.filter((n) => n.stack).map((n) => n.stack!))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  return [...(loose.length ? [{ stack: null, notebooks: loose }] : []), ...names.map((st) => ({ stack: st, notebooks: s.notebooks.filter((n) => n.stack === st).sort(by) }))];
}

// ---------- tags ----------
export const normTag = (t: string): string => clip(t.trim().replace(/^#+/, "").replace(/[,;]/g, " "), 30);

export function withTag(tags: string[] | undefined, t: string): string[] {
  const tag = normTag(t);
  const cur = tags ?? [];
  if (!tag || cur.some((x) => same(x, tag))) return cur;
  return [...cur, tag].slice(0, 30);
}
export const withoutTag = (tags: string[] | undefined, t: string): string[] => (tags ?? []).filter((x) => !same(x, t));

export function allTags(notes: NoteItem[]): { tag: string; count: number }[] {
  const m = new Map<string, { tag: string; count: number }>();
  for (const n of notes) {
    if (isDeleted(n)) continue;
    for (const t of n.tags ?? []) {
      const k = t.toLowerCase();
      const e = m.get(k);
      if (e) e.count++;
      else m.set(k, { tag: t, count: 1 });
    }
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, undefined, { sensitivity: "base" }));
}

export type NoteFilter = { notebook?: string; tag?: string };
export function filterNotes(notes: NoteItem[], f: NoteFilter, s: NbState): NoteItem[] {
  return notes.filter((n) => (!f.notebook || notebookIdOf(n, s) === f.notebook) && (!f.tag || (n.tags ?? []).some((t) => same(t, f.tag!))));
}

// ---------- shortcuts ----------
export const hasShortcut = (s: NbState, kind: Shortcut["kind"], ref: string) => s.shortcuts.some((x) => x.kind === kind && x.ref === ref);
export const toggleShortcut = (s: NbState, kind: Shortcut["kind"], ref: string): NbState =>
  hasShortcut(s, kind, ref) ? { ...s, shortcuts: s.shortcuts.filter((x) => !(x.kind === kind && x.ref === ref)) } : { ...s, shortcuts: [...s.shortcuts, { kind, ref }].slice(0, 50) };

// ---------- links between notes: [[Title]] ----------
export function linkTitles(text: string): string[] {
  return [...new Set([...text.matchAll(/\[\[([^\]\n]{1,80})\]\]/g)].map((m) => m[1].trim()).filter(Boolean))];
}
export function resolveLink(notes: NoteItem[], title: string): NoteItem | null {
  const live = notes.filter((n) => !isDeleted(n));
  return live.find((n) => same(noteTitle(n), title)) ?? null;
}
export function backlinks(notes: NoteItem[], note: NoteItem): NoteItem[] {
  const mine = noteTitle(note);
  return notes.filter((n) => n.id !== note.id && !isDeleted(n) && linkTitles(n.text).some((t) => same(t, mine)));
}

// ---------- Home ----------
const ms = (s: string) => Date.parse(s) || 0;
export const recentNotes = (notes: NoteItem[], n = 5): NoteItem[] =>
  notes.filter((x) => !isDeleted(x)).sort((a, b) => ms(lastChanged(b)) - ms(lastChanged(a))).slice(0, n);

/** Older notes worth a second look: not changed for 30 days, a different handful each day. */
export function suggestedNotes(notes: NoteItem[], now = new Date(), n = 3): NoteItem[] {
  const old = notes.filter((x) => !isDeleted(x) && now.getTime() - ms(lastChanged(x)) > 30 * 86_400_000);
  const day = Math.floor(now.getTime() / 86_400_000);
  return [...old]
    .map((x, i) => ({ x, k: ((day + 1) * 2654435761 + i * 40503) % 997 }))
    .sort((a, b) => a.k - b.k)
    .slice(0, n)
    .map((e) => e.x);
}
