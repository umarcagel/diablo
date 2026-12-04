import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";

import { EnexStream, importFile, type ImportedNote } from "../shared/note-import";
import { notesChanged } from "./notes-events";
import { addNote, kv, loadNotes, notebookByName, saveNotes } from "./storage";

export type ImportReport = { notes: number; files: number; skipped: string[] };

/** Pick one or more files (Evernote .enex, Markdown, HTML, text) and add their notes. Returns null if cancelled. */
export async function importNotes(): Promise<ImportReport | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: true });
  if (res.canceled) return null;
  const report: ImportReport = { notes: 0, files: 0, skipped: [] };
  for (const f of res.assets) {
    try {
      const isEnex = /\.enex$/i.test(f.name);
      let nbId: string | null = null;
      let count = 0;
      const dates = new Map<string, string>();
      const add = async (found: ImportedNote[]) => {
        if (!found.length) return;
        if (isEnex && !nbId) nbId = await notebookByName(kv, f.name.replace(/\.enex$/i, "").slice(0, 60) || "Imported");
        for (const n of found) {
          const made = await addNote(kv, n.text, n.title, { ...(nbId ? { notebook: nbId } : {}), tags: n.tags });
          if (n.created) dates.set(made.id, n.created);
          report.notes++;
          count++;
        }
      };
      if (isEnex) {
        // Evernote exports can be hundreds of MB (attachments). Read in pieces so memory stays small.
        const stream = new EnexStream();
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
      if (!count) {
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
  return report;
}
