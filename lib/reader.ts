/** Loading text to read aloud (PDF, web article, note, pasted text) and controlling the reader. */
import { cleanForSpeech, describeStatus, docId, htmlToArticle, parseLibrary, parseStatus, safeArticleUrl, type ReaderCmd, type ReaderStatus } from "../shared/reader";
import { nativeReader } from "./reader-native";
import { findNote } from "../shared/notes";
import { loadNotes, type KV } from "./storage/store";

export type ReadResult = { ok: true; title: string; resumedAt?: number; total?: number } | { ok: false; error: string };

const NEEDS_BUILD = "Reading aloud needs the newest Diablo build. Please update the app.";
const MAX_CHARS = 4_000_000;

export function readerStatus(): ReaderStatus {
  const r = nativeReader();
  return r ? parseStatus(r.status()) : parseStatus("{}");
}

function begin(id: string, title: string, text: string, fromStart: boolean): ReadResult {
  const r = nativeReader();
  if (!r) return { ok: false, error: NEEDS_BUILD };
  const clean = cleanForSpeech(text).slice(0, MAX_CHARS);
  if (clean.length < 20) return { ok: false, error: "There was no readable text there." };
  let start = 0;
  if (!fromStart) {
    const saved = parseLibrary(r.library()).find((e) => e.id === id);
    if (saved && saved.chunk > 0) start = saved.chunk;
  }
  if (!r.start(id, title, clean, start)) return { ok: false, error: "There was no readable text there." };
  const st = parseStatus(r.status());
  return { ok: true, title, resumedAt: start > 0 ? Math.round((start * 100) / Math.max(1, st.total)) : undefined, total: st.total };
}

export async function readUrl(url: string, fromStart = false): Promise<ReadResult> {
  const safe = safeArticleUrl(url);
  if (!safe) return { ok: false, error: "I can only read public https web pages." };
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 25_000);
    const res = await fetch(safe, { signal: ctl.signal, headers: { "User-Agent": "Mozilla/5.0 (Android) Diablo" } });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, error: `The page didn't load (HTTP ${res.status}).` };
    const art = htmlToArticle(await res.text());
    return begin(docId("web", safe), art.title, art.text, fromStart);
  } catch {
    return { ok: false, error: "I couldn't load that page. Check the connection." };
  }
}

/** A PDF the user picks (any number of pages) or one given by file address. */
export async function readPdf(fileUri?: string, fromStart = false): Promise<ReadResult> {
  const r = nativeReader();
  if (!r) return { ok: false, error: NEEDS_BUILD };
  let uri = fileUri && /^(content|file):\/\//i.test(fileUri) ? fileUri : "";
  let name = "PDF";
  if (!uri) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const DocumentPicker = require("expo-document-picker");
    const res = await DocumentPicker.getDocumentAsync({ type: ["application/pdf"], copyToCacheDirectory: false, multiple: false });
    if (res.canceled || !res.assets?.[0]) return { ok: false, error: "No PDF was chosen." };
    uri = res.assets[0].uri;
    name = (res.assets[0].name ?? "PDF").replace(/\.pdf$/i, "");
  }
  try {
    const text = await r.extractPdfText(uri);
    if (cleanForSpeech(text).length < 20) return { ok: false, error: "That PDF has no text I can read aloud (it may be scanned pictures)." };
    return begin(docId("pdf", `${name}|${text.length}|${text.slice(0, 200)}`), name, text, fromStart);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "That PDF could not be read." };
  }
}

export async function readNoteAloud(kv: KV, words: string, fromStart = false): Promise<ReadResult> {
  const n = findNote(await loadNotes(kv), words);
  if (!n) return { ok: false, error: "I couldn't find that note." };
  if (n.private) return { ok: false, error: "That note is private, so I will not read it out in the chat. Open it in Notes." };
  const title = n.title || n.text.split("\n")[0].slice(0, 60) || "Note";
  return begin(docId("note", n.id), title, `${title}.\n\n${n.text}`, fromStart);
}

export function readText(text: string, title = "Text"): ReadResult {
  return begin(docId("text", text.slice(0, 300) + text.length), title, text, true);
}

/** Continue the last document (or a named one from the library). */
export function continueReading(): ReadResult {
  const r = nativeReader();
  if (!r) return { ok: false, error: NEEDS_BUILD };
  const last = parseLibrary(r.library())[0];
  if (!last) return { ok: false, error: "There's nothing to continue yet." };
  if (!r.resumeDoc(last.id)) return { ok: false, error: "I no longer have that document stored." };
  return { ok: true, title: last.title, resumedAt: Math.round((last.chunk * 100) / Math.max(1, last.total)), total: last.total };
}

/** Run a spoken or tool command. Returns a short line to say back. */
export function controlReader(cmd: ReaderCmd): string {
  const r = nativeReader();
  if (!r) return NEEDS_BUILD;
  if (cmd === "where") return describeStatus(parseStatus(r.status()));
  if (cmd === "resume") {
    const st = parseStatus(r.status());
    if (st.state === "idle") {
      const c = continueReading();
      return c.ok ? `Continuing “${c.title}” from ${c.resumedAt ?? 0}%.` : c.error;
    }
    r.control("resume");
    return "Continuing.";
  }
  const st = parseStatus(r.status());
  if (st.state === "idle") return "I'm not reading anything right now.";
  const out = parseStatus(r.control(cmd));
  void out;
  return { pause: "Paused. Say “continue reading” when you're ready.", stop: "Stopped. I'll remember where you were.", back: "Back a little.", forward: "Skipping ahead.", faster: "Faster.", slower: "Slower." }[cmd];
}
