/** Pictures, scans, files, voice notes and sketches kept with a note. Pure helpers; the files themselves are handled in lib/note-attachments.ts. */
export type AttKind = "image" | "scan" | "pdf" | "file" | "audio" | "sketch";
export type Stroke = { c: string; w: number; d: string };
export type Sketch = { w: number; h: number; strokes: Stroke[]; bg?: string };
export type NoteAtt = { id: string; kind: AttKind; name: string; uri: string; mime: string; size: number; addedAt: string; text?: string; sketch?: Sketch; ms?: number };
export type AttMap = Record<string, NoteAtt[]>;

export const MAX_PER_NOTE = 1_000_000;
export const MAX_FILE_BYTES = 8 * 1024 * 1024 * 1024; // the file is only copied, so the phone's free space is the real limit
export const MAX_STROKES = 100_000;

export function kindOf(mime: string, name: string): AttKind {
  const m = (mime || "").toLowerCase();
  const n = name.toLowerCase();
  if (m.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic)$/.test(n)) return "image";
  if (m === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  if (m.startsWith("audio/") || /\.(mp3|m4a|aac|wav|ogg|opus|3gp)$/.test(n)) return "audio";
  return "file";
}

export const newAttId = (random: () => number = Math.random): string => `at-${Math.floor(random() * 36 ** 6).toString(36).padStart(6, "0")}${Date.now().toString(36).slice(-3)}`;

export function parseMap(raw: unknown): AttMap {
  const out: AttMap = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const ok = list.filter((a): a is NoteAtt => !!a && typeof a === "object" && typeof (a as NoteAtt).id === "string" && typeof (a as NoteAtt).kind === "string" && typeof (a as NoteAtt).name === "string");
    if (ok.length) out[id] = ok.slice(0, MAX_PER_NOTE);
  }
  return out;
}

export const attachmentsOf = (m: AttMap, noteId: string): NoteAtt[] => m[noteId] ?? [];

export function addAtt(m: AttMap, noteId: string, a: NoteAtt): AttMap {
  const cur = m[noteId] ?? [];
  if (cur.length >= MAX_PER_NOTE) return m;
  return { ...m, [noteId]: [...cur, a] };
}
export function removeAtt(m: AttMap, noteId: string, id: string): AttMap {
  const next = (m[noteId] ?? []).filter((a) => a.id !== id);
  const { [noteId]: _gone, ...rest } = m;
  return next.length ? { ...rest, [noteId]: next } : rest;
}
export function setAttText(m: AttMap, noteId: string, id: string, text: string): AttMap {
  const cur = m[noteId];
  if (!cur) return m;
  return { ...m, [noteId]: cur.map((a) => (a.id === id ? { ...a, text } : a)) };
}
/** Notes whose attachments are gone from the phone's notes (so their files can be cleaned up). */
export const orphanIds = (m: AttMap, live: Set<string>): string[] => Object.keys(m).filter((id) => !live.has(id));

/** Note ids with a picture, scan or file whose name or words match every search word. */
export function searchAttachments(m: AttMap, query: string): string[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return [];
  return Object.entries(m)
    .filter(([, list]) => list.some((a) => {
      const hay = `${a.name} ${a.text ?? ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    }))
    .map(([id]) => id);
}

export function fmtSize(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}
export function fmtTime(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Drops the oldest strokes if a drawing is huge, so one sketch never bloats storage. */
export const trimSketch = (s: Sketch): Sketch => (s.strokes.length > MAX_STROKES ? { ...s, strokes: s.strokes.slice(-MAX_STROKES) } : s);

export const safeName = (n: string): string => n.replace(/[^\w.\- ]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 80) || "file";
