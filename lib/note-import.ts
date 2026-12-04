import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";

import { importFile } from "../shared/note-import";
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
      if ((f.size ?? 0) > 25 * 1024 * 1024) {
        report.skipped.push(`${f.name} (too big)`);
        continue;
      }
      const raw = await FileSystem.readAsStringAsync(f.uri);
      const found = importFile(f.name, raw).slice(0, 2000);
      if (!found.length) {
        report.skipped.push(f.name);
        continue;
      }
      const isEnex = /\.enex$/i.test(f.name);
      const nbId = isEnex ? await notebookByName(kv, f.name.replace(/\.enex$/i, "").slice(0, 60) || "Imported") : null;
      const dates = new Map<string, string>();
      for (const n of found) {
        const made = await addNote(kv, n.text, n.title, { ...(nbId ? { notebook: nbId } : {}), tags: n.tags });
        if (n.created) dates.set(made.id, n.created);
        report.notes++;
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
