/** What you can do with an open document besides look at it: read it aloud, keep it as a note, look for tasks in it. */
import { readDocument } from "./files-api";
import { suggestFromText } from "./devnotes";
import { notesChanged } from "./notes-events";
import { readPdf, readText } from "./reader";
import { nativeReader } from "./reader-native";
import { addNote, type KV } from "./storage/store";
import { docKind, docText } from "../shared/docs";
import { cleanForSpeech } from "../shared/reader";

const ROOT_URI = "file:///storage/emulated/0/";
export type DocResult = { ok: boolean; text?: string; error?: string };

const title = (name: string) => name.replace(/\.[^.]+$/, "").slice(0, 80) || "Document";

/** The words in a document file, whatever its kind. */
export async function documentText(path: string, name: string): Promise<DocResult> {
  const kind = docKind(name);
  if (!kind) return { ok: false, error: "Diablo can read PDF, Word, Excel and PowerPoint files." };
  if (kind === "pdf") {
    const r = nativeReader();
    if (!r) return { ok: false, error: "Reading PDFs needs the newest Diablo build." };
    try {
      const text = await r.extractPdfText(ROOT_URI + path.split("/").map(encodeURIComponent).join("/"));
      if (cleanForSpeech(text).length < 20) return { ok: false, error: "That PDF has no text (it may be scanned pictures)." };
      return { ok: true, text };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "That PDF could not be read." };
    }
  }
  const d = await readDocument(path);
  if (!d.ok || !d.doc) return { ok: false, error: d.error ?? "It could not be read." };
  const text = docText(d.doc);
  return text.trim() ? { ok: true, text } : { ok: false, error: "There is no text in that file." };
}

export async function readDocumentAloud(path: string, name: string): Promise<{ ok: boolean; error?: string; message?: string }> {
  if (docKind(name) === "pdf") {
    const r = await readPdf(ROOT_URI + path.split("/").map(encodeURIComponent).join("/"), true);
    return r.ok ? { ok: true, message: `Reading ${r.title} aloud.` } : { ok: false, error: r.error };
  }
  const t = await documentText(path, name);
  if (!t.ok || !t.text) return { ok: false, error: t.error };
  const r = readText(t.text, title(name));
  return r.ok ? { ok: true, message: `Reading ${r.title} aloud.` } : { ok: false, error: r.error };
}

export async function saveDocumentAsNote(kv: KV, path: string, name: string): Promise<{ ok: boolean; error?: string; message?: string }> {
  const t = await documentText(path, name);
  if (!t.ok || !t.text) return { ok: false, error: t.error };
  await addNote(kv, t.text.slice(0, 20000), title(name));
  notesChanged();
  return { ok: true, message: "Saved a copy in your Diablo notes." };
}

export async function findDocumentTasks(kv: KV, path: string, name: string): Promise<{ ok: boolean; error?: string; message?: string }> {
  const t = await documentText(path, name);
  if (!t.ok || !t.text) return { ok: false, error: t.error };
  const r = await suggestFromText(kv, path, title(name), t.text);
  if (r.error) return { ok: false, error: r.error };
  return { ok: true, message: r.found ? `Found ${r.found} possible task${r.found === 1 ? "" : "s"}. Check Tasks & inbox.` : "No dates to act on were found." };
}
