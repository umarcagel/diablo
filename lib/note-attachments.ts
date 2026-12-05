/** Keeps note attachments on the phone: copies the file into Diablo's storage, remembers it, reads the words in pictures. */
import * as FileSystem from "expo-file-system/legacy";

import { addAtt, MAX_FILE_BYTES, newAttId, orphanIds, parseMap, removeAtt, safeName, setAttText, type AttKind, type AttMap, type NoteAtt, type Sketch } from "../shared/note-attachments";
import { callAsync, shareableUri } from "./files-api";
import { nativeReader } from "./reader-native";
import { nativeMedia } from "./media/native";
import { notesChanged } from "./notes-events";
import type { KV } from "./storage/store";

const KEY = "diablo.noteatt.v1";
const dir = () => `${FileSystem.documentDirectory ?? ""}note-files/`;

export async function loadAtts(kv: KV): Promise<AttMap> {
  try {
    const raw = await kv.getItem(KEY);
    return raw ? parseMap(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}
const save = async (kv: KV, m: AttMap) => kv.setItem(KEY, JSON.stringify(m));

export async function readWords(kind: AttKind, uri: string): Promise<string> {
  try {
    if (kind === "image" || kind === "scan") {
      const r = await callAsync("ocrImage", uri);
      return r.ok ? String(r.data?.text ?? "") : "";
    }
    if (kind === "pdf") {
      const r = nativeReader();
      return r ? (await r.extractPdfText(uri)).replace(/\s+/g, " ").trim() : "";
    }
  } catch {
    /* no words found; the name is still searchable */
  }
  return "";
}

export class AttachError extends Error {}

/** Copies a file in and records it. The words in it are read afterwards, so the note never waits. */
export async function attachFile(kv: KV, noteId: string, f: { uri: string; name: string; mime: string; kind: AttKind; ms?: number }, opts?: { words?: boolean }): Promise<NoteAtt> {
  const id = newAttId();
  await FileSystem.makeDirectoryAsync(dir(), { intermediates: true }).catch(() => undefined);
  const to = `${dir()}${id}-${safeName(f.name)}`;
  await FileSystem.copyAsync({ from: f.uri, to });
  const info = await FileSystem.getInfoAsync(to).catch(() => null);
  const size = info && info.exists && "size" in info ? Number(info.size) || 0 : 0;
  if (size > MAX_FILE_BYTES) {
    await FileSystem.deleteAsync(to, { idempotent: true }).catch(() => undefined);
    throw new AttachError(`“${f.name}” is too big to keep in a note (limit 40 MB).`);
  }
  const att: NoteAtt = { id, kind: f.kind, name: f.name, uri: to, mime: f.mime, size, addedAt: new Date().toISOString(), ...(f.ms ? { ms: f.ms } : {}) };
  const cur = await loadAtts(kv);
  const m = addAtt(cur, noteId, att);
  if ((m[noteId]?.length ?? 0) === (cur[noteId]?.length ?? 0)) {
    await FileSystem.deleteAsync(to, { idempotent: true }).catch(() => undefined);
    throw new AttachError("That note already has the most attachments it can hold.");
  }
  await save(kv, m);
  notesChanged();
  if (opts?.words !== false) void readWords(f.kind, to).then(async (text) => {
    if (!text) return;
    await save(kv, setAttText(await loadAtts(kv), noteId, id, text));
    notesChanged();
  });
  return att;
}

export async function attachSketch(kv: KV, noteId: string, sketch: Sketch): Promise<void> {
  const att: NoteAtt = { id: newAttId(), kind: "sketch", name: "Sketch", uri: "", mime: "application/json", size: 0, addedAt: new Date().toISOString(), sketch };
  await save(kv, addAtt(await loadAtts(kv), noteId, att));
  notesChanged();
}

export async function dropAtt(kv: KV, noteId: string, id: string): Promise<void> {
  const m = await loadAtts(kv);
  const a = (m[noteId] ?? []).find((x) => x.id === id);
  if (a?.uri) await FileSystem.deleteAsync(a.uri, { idempotent: true }).catch(() => undefined);
  await save(kv, removeAtt(m, noteId, id));
  notesChanged();
}

/** Deletes the files of notes that were erased for good. */
export async function cleanAttachments(kv: KV, liveIds: Set<string>): Promise<void> {
  const m = await loadAtts(kv);
  const gone = orphanIds(m, liveIds);
  if (!gone.length) return;
  let next = m;
  for (const id of gone) {
    for (const a of m[id] ?? []) if (a.uri) await FileSystem.deleteAsync(a.uri, { idempotent: true }).catch(() => undefined);
    const { [id]: _x, ...rest } = next;
    next = rest;
  }
  await save(kv, next);
}

const randomName = (n: string) => /^[0-9a-f]{8}-[0-9a-f]{4}/i.test(n) || /^attachment-\d+\./i.test(n);

/** Copies an attachment into Downloads/Diablo (named after the note when its own name is a random string). Returns the path, or an error text. */
export async function saveAttachmentToPhone(a: NoteAtt, noteTitle: string, index = 0): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const native = nativeMedia();
  if (!native?.copyToDownloads || !a.uri) return { ok: false, error: "Saving is not available in this version of the app." };
  const ext = /\.[A-Za-z0-9]{1,6}$/.exec(a.name)?.[0] ?? "";
  const base = randomName(a.name) ? `${safeName(noteTitle || "Note")}${index ? ` ${index + 1}` : ""}${ext}` : safeName(a.name);
  try {
    const r = await native.copyToDownloads(a.uri, base, a.mime || "application/octet-stream", "Diablo");
    return { ok: true, path: r.path };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The file could not be saved." };
  }
}

export const openAttachment = (a: NoteAtt): boolean => (a.uri ? nativeMedia()?.openUri(shareableUri(a.uri), a.mime || "*/*") ?? false : false);

/** Reads the words in imported pictures and PDFs one at a time, in the background, so searching finds them. */
export async function readWordsLater(kv: KV, list: { noteId: string; id: string; kind: AttKind; uri: string }[]): Promise<void> {
  for (const a of list) {
    if (a.kind !== "image" && a.kind !== "pdf") continue;
    const text = await readWords(a.kind, a.uri);
    if (!text) continue;
    await save(kv, setAttText(await loadAtts(kv), a.noteId, a.id, text));
  }
  notesChanged();
}
