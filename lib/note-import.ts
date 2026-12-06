import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";

import { Alert } from "react-native";

import { kindOf } from "../shared/note-attachments";
import { EnexStream, importFile, type EnexAttachments, type ImportedNote } from "../shared/note-import";
import { contentHash } from "../shared/notes";
import { mimeFor, planZip } from "../shared/zip-import";
import { attachFile, readWordsLater } from "./note-attachments";
import { callAsync } from "./files-api";
import { notesChanged } from "./notes-events";
import { addNote, kv, loadNotes, notebookByName, saveNotes } from "./storage";

export type ImportReport = { notes: number; files: number; skipped: string[]; attachments: number; duplicates: number };

const askAttachments = (mb: number): Promise<EnexAttachments> =>
  new Promise((resolve) => {
    Alert.alert(
      "Bring attachments too?",
      `Pictures and files inside your Evernote export would be copied onto this phone (the file is about ${mb} MB, attachments are most of that). Notes only is the lightest.`,
      [
        { text: "Notes only", onPress: () => resolve("none") },
        { text: "Pictures too", onPress: () => resolve("images") },
        { text: "Everything", onPress: () => resolve("all") },
      ],
      { cancelable: true, onDismiss: () => resolve("none") },
    );
  });

async function listAll(dir: string, prefix = ""): Promise<string[]> {
  const out: string[] = [];
  for (const name of await FileSystem.readDirectoryAsync(dir)) {
    const rel = prefix ? `${prefix}/${name}` : name;
    const info = await FileSystem.getInfoAsync(`${dir}/${name}`);
    if (info.exists && info.isDirectory) out.push(...(await listAll(`${dir}/${name}`, rel)));
    else out.push(rel);
  }
  return out;
}

/** A .zip of notes (Inkpad "Standard Files" and similar): text/Markdown/HTML files become notes, folders become notebooks, pictures and PDFs become attachments. */
async function importZip(f: { uri: string; name: string }, report: ImportReport, later: { noteId: string; id: string; kind: import("../shared/note-attachments").AttKind; uri: string }[], onProgress?: (t: string) => void): Promise<boolean> {
  const un = await callAsync("unzipToCache", f.uri);
  const dir = un.ok ? String(un.data?.dir ?? "") : "";
  if (!dir) return false;
  try {
    const plan = planZip(await listAll(dir));
    if (!plan.notes.length) {
      if (plan.archiveOnly) report.skipped.push(`${f.name} (this looks like Inkpad's own backup. In Inkpad choose Export, then Standard Files (.zip))`);
      return false;
    }
    const have = new Set((await loadNotes(kv)).map((x) => contentHash(x)));
    const attach = async (noteId: string, rel: string) => {
      try {
        const name = rel.slice(rel.lastIndexOf("/") + 1);
        const att = await attachFile(kv, noteId, { uri: `${dir}/${rel}`, name, mime: mimeFor(name), kind: kindOf(mimeFor(name), name) }, { words: false });
        later.push({ noteId, id: att.id, kind: att.kind, uri: att.uri });
        report.attachments++;
      } catch {
        /* too big: the note itself is kept */
      }
    };
    for (const n of plan.notes) {
      const raw = await FileSystem.readAsStringAsync(`${dir}/${n.path}`);
      const found = importFile(n.kind === "html" ? `${n.title}.html` : `${n.title}.txt`, raw);
      if (!found.length) continue;
      const nb = n.notebook ? await notebookByName(kv, n.notebook.slice(0, 60)) : null;
      if (have.has(contentHash({ title: found[0].title || n.title, text: found[0].text, ...(nb ? { notebook: nb } : {}), tags: found[0].tags }))) {
        report.duplicates++;
        continue;
      }
      const made = await addNote(kv, found[0].text, found[0].title || n.title, { ...(nb ? { notebook: nb } : {}), tags: found[0].tags });
      report.notes++;
      onProgress?.(`Importing… ${report.notes} notes`);
      for (const a of n.attachments) await attach(made.id, a);
    }
    if (plan.strayFiles.length) {
      const nb = await notebookByName(kv, "Imported files");
      for (const p of plan.strayFiles) {
        const name = p.slice(p.lastIndexOf("/") + 1);
        const made = await addNote(kv, name.replace(/\.[^.]+$/, ""), name.replace(/\.[^.]+$/, ""), { notebook: nb, tags: [] });
        report.notes++;
        await attach(made.id, p);
      }
    }
    return true;
  } finally {
    await FileSystem.deleteAsync(dir, { idempotent: true }).catch(() => undefined);
  }
}

/** Pick one or more files (Evernote .enex, Markdown, HTML, text) and add their notes. Returns null if cancelled. */
export async function importNotes(onProgress?: (text: string) => void, chosen?: { uri: string; name: string; size?: number }[]): Promise<ImportReport | null> {
  const res: { canceled: boolean; assets: { uri: string; name: string; size?: number }[] } = chosen
    ? { canceled: false, assets: chosen }
    : await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: true });
  if (res.canceled) return null;
  const report: ImportReport = { notes: 0, files: 0, skipped: [], attachments: 0, duplicates: 0 };
  const later: { noteId: string; id: string; kind: import("../shared/note-attachments").AttKind; uri: string }[] = [];
  const firstEnex = res.assets.find((a) => /\.enex$/i.test(a.name));
  const mode: EnexAttachments = firstEnex ? await askAttachments(Math.round((firstEnex.size ?? 0) / 1024 / 1024)) : "none";
  for (const f of res.assets) {
    if (/\.zip$/i.test(f.name)) {
      try {
        if (await importZip(f, report, later, onProgress)) report.files++;
        else report.skipped.push(f.name);
      } catch {
        report.skipped.push(f.name);
      }
      continue;
    }
    try {
      const isEnex = /\.enex$/i.test(f.name);
      let nbId: string | null = null;
      let count = 0;
      const dates = new Map<string, string>();
      const have = new Set((await loadNotes(kv)).map((x) => `${x.title ?? ""}|${x.createdAt}`));
      const add = async (found: ImportedNote[]) => {
        if (!found.length) return;
        if (isEnex && !nbId) nbId = await notebookByName(kv, f.name.replace(/\.enex$/i, "").slice(0, 60) || "Imported");
        for (const n of found) {
          if (n.created && have.has(`${n.title}|${n.created}`)) {
            report.duplicates++;
            continue;
          }
          const made = await addNote(kv, n.text, n.title, { ...(nbId ? { notebook: nbId } : {}), tags: n.tags });
          if (n.created) dates.set(made.id, n.created);
          report.notes++;
          count++;
          onProgress?.(`Importing… ${report.notes} notes${report.attachments ? `, ${report.attachments} attachments` : ""}`);
          for (const file of n.files ?? []) {
            const tmp = `${FileSystem.cacheDirectory ?? ""}import-${Date.now().toString(36)}.tmp`;
            try {
              await FileSystem.writeAsStringAsync(tmp, file.data, { encoding: FileSystem.EncodingType.Base64 });
              const att = await attachFile(kv, made.id, { uri: tmp, name: file.name, mime: file.mime, kind: kindOf(file.mime, file.name) }, { words: false });
              later.push({ noteId: made.id, id: att.id, kind: att.kind, uri: att.uri });
              report.attachments++;
            } catch {
              /* too big or full: the note itself is kept */
            } finally {
              await FileSystem.deleteAsync(tmp, { idempotent: true }).catch(() => undefined);
            }
          }
        }
      };
      if (isEnex) {
        // Evernote exports can be hundreds of MB (attachments). Read in pieces so memory stays small.
        const stream = new EnexStream(mode);
        const PIECE = 3 * 1024 * 1024;
        const total = f.size ?? 0;
        for (let pos = 0; ; pos += PIECE) {
          if (total && pos >= total) break;
          const part = await FileSystem.readAsStringAsync(f.uri, { position: pos, length: PIECE });
          if (!part) break;
          await add(stream.push(part));
        }
        await add(stream.end());
      } else {
        if ((f.size ?? 0) > 50 * 1024 * 1024) {
          report.skipped.push(`${f.name} (too big)`);
          continue;
        }
        await add(importFile(f.name, await FileSystem.readAsStringAsync(f.uri)));
      }
      if (!count && !report.duplicates) {
        report.skipped.push(f.name);
        continue;
      }
      if (dates.size) await saveNotes(kv, (await loadNotes(kv)).map((x) => (dates.has(x.id) ? { ...x, createdAt: dates.get(x.id)!, updatedAt: dates.get(x.id)! } : x)));
      report.files++;
    } catch {
      report.skipped.push(f.name);
    }
  }
  notesChanged();
  if (later.length) void readWordsLater(kv, later);
  return report;
}
