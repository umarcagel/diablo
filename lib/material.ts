/** Diablo's own material (see shared/material.ts): activity log, notes, tasks and the file index. Private notes are never read here. */
import { answerActivity, parseActivityQuestion, parseSearchCommand, pickSnippets, snippetLine } from "../shared/material";
import { openNotes, visibleNotes, noteTitle } from "../shared/notes";
import { loadActivity } from "./activity";
import { searchEverything } from "./phone-search";
import { kv, listTasks, loadNotes } from "./storage";

/** A local answer to "what did I do today?" or "when did I last …?", or null. No AI, no internet. */
export async function activityReply(text: string): Promise<string | null> {
  try {
    const q = parseActivityQuestion(text, Date.now());
    return q ? answerActivity(q, await loadActivity(kv), Date.now()) : null;
  } catch { return null; }
}

/** "search my notes for solar": the phone-wide search, run on the phone itself. */
export async function searchReply(text: string): Promise<string | null> {
  try {
    const c = parseSearchCommand(text);
    if (!c) return null;
    return (await searchEverything(kv, { q: c.q }, c.scope)).text;
  } catch { return null; }
}

/** A few lines from your own notes, tasks and activity that help answer this question. Used when the AI is asked. */
export async function materialLines(question: string): Promise<string[]> {
  try {
    const notes = openNotes(visibleNotes(await loadNotes(kv))).map((n) => ({ title: noteTitle(n), text: n.text }));
    const tasks = (await listTasks(kv, "open")).map((t) => ({ title: t.title }));
    return pickSnippets(question, { notes, tasks, activity: await loadActivity(kv) }).map(snippetLine);
  } catch { return []; }
}
