/** Gathers the phone's own material for a question: open notes, saved chats, file contents. Private notes are never read. */
import { evidenceBlock, evidenceLines, rankPassages, terms, wantsEvidence, type Doc, type Passage } from "../shared/evidence";
import { noteTitle, openNotes, visibleNotes } from "../shared/notes";
import { listChats, loadChat } from "./chats";
import { searchFiles } from "./phone-search";
import { kv, loadNotes } from "./storage";

export async function findEvidence(question: string, max = 5): Promise<Passage[]> {
  try {
    if (!wantsEvidence(question)) return [];
    const docs: Doc[] = openNotes(visibleNotes(await loadNotes(kv))).map((n) => ({ source: "note", title: noteTitle(n), text: n.text }));
    try {
      for (const c of (await listChats()).slice(0, 25)) {
        const msgs = await loadChat(c.id);
        if (msgs) docs.push({ source: "chat", title: c.title, text: msgs.filter((m) => m.kind === "text").map((m) => `${m.role === "user" ? "You" : "Diablo"}: ${m.text}`).join("\n\n").slice(0, 20000) });
      }
    } catch { /* chats are a bonus */ }
    try {
      const key = [...new Set(terms(question))].slice(0, 6).join(" ");
      const r = key ? await searchFiles({ q: key }) : null;
      for (const h of r?.items.slice(0, 8) ?? []) if (h.snippet) docs.push({ source: "file", title: h.name, text: h.snippet });
    } catch { /* files are a bonus */ }
    return rankPassages(question, docs, max);
  } catch { return []; }
}

export async function evidenceFor(question: string): Promise<string> { return evidenceBlock(await findEvidence(question)); }
export async function evidenceMemoryLines(question: string): Promise<string[]> { return evidenceLines(await findEvidence(question, 3)); }
