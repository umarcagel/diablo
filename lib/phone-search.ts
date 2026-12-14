import { loadNotes, listTasks, type KV } from "./storage/store";
import { callAsync } from "./files-api";
import { nativeBool, nativeJson } from "./phone-control";
import { noteTitle } from "../shared/notes";
import { openNotes, visibleNotes } from "../shared/notes";
import { coverageLine, describeSearch, parseResult, rankTextHits, toNativeOptions, type SearchOptions, type SearchResult, type TextHit } from "../shared/phone-search";

export type { SearchOptions, SearchResult } from "../shared/phone-search";

/** Searches the phone's file index: names and the words read inside files. Null when the index is not ready or file access is missing. */
export async function searchFiles(opts: SearchOptions): Promise<SearchResult | null> {
  try {
    if (!nativeBool("hasAllFiles")) return null;
    const st = nativeJson("indexStatus");
    if (!st.ok || !Number((st.data as { files?: number } | undefined)?.files)) {
      nativeJson("indexRefresh", true);
      return null;
    }
    const r = await callAsync("indexSearchAdvanced", toNativeOptions(opts));
    return r.ok ? parseResult(r.data) : null;
  } catch {
    return null;
  }
}

export type NotesAndTasks = { notes: TextHit[]; tasks: TextHit[] };

/** Diablo's own notes and tasks. */
export async function searchNotesAndTasks(kv: KV, q: string, limit = 15): Promise<NotesAndTasks> {
  if (!q.trim()) return { notes: [], tasks: [] };
  const notes = openNotes(visibleNotes(await loadNotes(kv)));
  const tasks = await listTasks(kv, "all");
  return {
    notes: rankTextHits(q, notes, (n) => ({ title: noteTitle(n), body: n.text }), limit),
    tasks: rankTextHits(q, tasks.filter((t) => !t.dropped), (t) => ({ title: t.title, body: [t.due, t.dueDate].filter(Boolean).join(" ") }), limit),
  };
}

export type EverythingResult = { files: SearchResult | null; notes: TextHit[]; tasks: TextHit[]; text: string };

/** One search across files (names and contents, both internal storage and the memory card), notes and tasks. */
export async function searchEverything(kv: KV, opts: SearchOptions, scope: "everything" | "files" | "notes" | "tasks" = "everything"): Promise<EverythingResult> {
  const wantFiles = scope === "everything" || scope === "files";
  const wantText = scope === "everything" || scope === "notes" || scope === "tasks";
  const files = wantFiles ? await searchFiles(opts) : null;
  const nt = wantText ? await searchNotesAndTasks(kv, opts.q) : { notes: [], tasks: [] };
  const notes = scope === "tasks" ? [] : nt.notes;
  const tasks = scope === "notes" ? [] : nt.tasks;
  const parts: string[] = [];
  if (wantFiles) {
    if (files) parts.push(`FILES (${files.totalMatches})\n${describeSearch(files)}`);
    else parts.push("FILES\nThe file index is not ready yet (or file access is off). Try again in a minute.");
  }
  if (notes.length) parts.push(`NOTES (${notes.length})\n${notes.map((n) => `[${n.id}] ${n.title}\n   “…${n.snippet}…”`).join("\n")}`);
  if (tasks.length) parts.push(`TASKS (${tasks.length})\n${tasks.map((t) => `[${t.id}] ${t.title}`).join("\n")}`);
  if (!parts.length || (wantFiles && files && !files.items.length && !notes.length && !tasks.length)) parts.push(`Nothing found. ${files ? coverageLine(files) : ""}`.trim());
  return { files, notes, tasks, text: parts.join("\n\n") };
}
