/** Looks across open notes, tasks, memories, saved chats and files for one subject. Private notes are never read. */
import { logActivity } from "./activity";
import { listChats, loadChat } from "./chats";
import { searchFiles } from "./phone-search";
import { kv, loadMemories, loadNotes, loadTasks } from "./storage";
import { rankPassages, terms, type Doc } from "../shared/evidence";
import { everythingText } from "../shared/everything";
import { noteTitle, openNotes, visibleNotes } from "../shared/notes";

export async function everythingAbout(subject: string): Promise<string> {
  const docs: Doc[] = openNotes(visibleNotes(await loadNotes(kv))).map((n) => ({ source: "note", title: noteTitle(n), text: n.text }));
  try { for (const t of await loadTasks(kv)) if (!t.dropped) docs.push({ source: "task", title: t.title, text: `${t.title}${t.done ? " (done)" : ""}${t.dueDate ? ` due ${t.dueDate}` : ""}` }); } catch { /* tasks are a bonus */ }
  try { for (const m of await loadMemories(kv)) docs.push({ source: "memory", title: "memory", text: m.text }); } catch { /* memories are a bonus */ }
  try {
    for (const c of await listChats()) {
      const msgs = await loadChat(c.id);
      if (msgs) docs.push({ source: "chat", title: c.title, text: msgs.filter((m) => m.kind === "text").map((m) => `${m.role === "user" ? "You" : "Diablo"}: ${m.text}`).join("\n\n") });
    }
  } catch { /* chats are a bonus */ }
  try {
    const key = [...new Set(terms(subject))].slice(0, 6).join(" ");
    const r = key ? await searchFiles({ q: key }) : null;
    for (const h of r?.items ?? []) if (h.snippet) docs.push({ source: "file", title: h.name, text: h.snippet });
  } catch { /* files are a bonus */ }
  const found = rankPassages(subject, docs, 40);
  void logActivity({ tool: "everything", cat: "other", summary: `Searched notes, tasks, memories, chats and files for one subject (${found.length} passages found)` });
  return everythingText(subject, found);
}
