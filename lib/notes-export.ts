import * as FileSystem from "expo-file-system/legacy";

import { makeZip, toBase64, utf8, type ZipEntry } from "../shared/zip";
import { combinedText, enex, exportable, markdownFiles, type ExportAttachment } from "../shared/notes-export";
import { loadAtts } from "./note-attachments";
import { kv, loadNbState, loadNotes } from "./storage";

export type ExportKind = "markdown" | "enex" | "text";
export type ExportResult = { ok: true; name: string; count: number; skipped: number } | { ok: false; reason: string };

const clean = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 80);
const MAX_ATTACH_BYTES = 80 * 1024 * 1024;

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Saves every note into a folder the person picks (like the backup does). */
export async function exportNotes(kind: ExportKind): Promise<ExportResult> {
  const notes = exportable(await loadNotes(kv));
  if (!notes.length) return { ok: false, reason: "There are no notes to export." };
  const nb = await loadNbState(kv);
  const SAF = FileSystem.StorageAccessFramework;
  const perm = await SAF.requestDirectoryPermissionsAsync();
  if (!perm.granted) return { ok: false, reason: "" };
  const stamp = `${new Date().toISOString().slice(0, 10)}-${Date.now().toString(36).slice(-3)}`;
  let skipped = 0;

  if (kind === "enex" || kind === "text") {
    const body = kind === "enex" ? enex(notes, nb) : combinedText(notes, nb);
    const base = `diablo-notes-${stamp}`;
    const uri = await SAF.createFileAsync(perm.directoryUri, base, kind === "enex" ? "application/xml" : "text/plain");
    await FileSystem.writeAsStringAsync(uri, body, { encoding: FileSystem.EncodingType.UTF8 });
    return { ok: true, name: `${base}.${kind === "enex" ? "enex" : "txt"}`, count: notes.length, skipped };
  }

  const atts = await loadAtts(kv);
  const names: Record<string, ExportAttachment[]> = {};
  const entries: ZipEntry[] = [];
  let bytes = 0;
  const files = markdownFiles(notes, nb, (() => {
    for (const n of notes) {
      const list = (atts[n.id] ?? []).filter((a) => a.uri);
      if (list.length) names[n.id] = list.map((a) => ({ name: a.name }));
    }
    return names;
  })());
  for (const f of files) entries.push({ name: f.path, data: utf8(f.text) });
  // attachments sit next to their note, in attachments/<note name>/
  const byNote = new Map(markdownFiles(notes, nb).map((f, i) => [exportable(notes)[i].id, f.path]));
  for (const n of notes) {
    for (const a of atts[n.id] ?? []) {
      if (!a.uri) continue;
      try {
        if (bytes + a.size > MAX_ATTACH_BYTES) {
          skipped++;
          continue;
        }
        const data = fromBase64(await FileSystem.readAsStringAsync(a.uri, { encoding: FileSystem.EncodingType.Base64 }));
        bytes += data.length;
        const note = byNote.get(n.id) ?? "Notes/x.md";
        const folder = note.slice(0, note.lastIndexOf("/"));
        const title = note.slice(note.lastIndexOf("/") + 1).replace(/\.md$/, "");
        entries.push({ name: `${folder}/attachments/${clean(title)}/${clean(a.name)}`, data });
      } catch {
        skipped++;
      }
    }
  }
  const zip = makeZip(entries);
  const base = `diablo-notes-${stamp}`;
  const uri = await SAF.createFileAsync(perm.directoryUri, base, "application/zip");
  await FileSystem.writeAsStringAsync(uri, toBase64(zip), { encoding: FileSystem.EncodingType.Base64 });
  return { ok: true, name: `${base}.zip`, count: notes.length, skipped };
}
