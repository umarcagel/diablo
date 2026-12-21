/** Turns notes into files other apps can use: Markdown (one file per note), Evernote (.enex) and one combined text file. Pure. */
import type { NoteItem } from "./backup";
import { notebookIdOf, type NbState } from "./notebooks";
import { noteTitle } from "./notes";

export type ExportFile = { path: string; text: string };
export type ExportAttachment = { name: string };

const clean = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 80);

export const exportable = (notes: NoteItem[]): NoteItem[] => notes.filter((n) => !n.deletedAt && !n.erased && !n.private); // private notes are never exported

const nbName = (n: NoteItem, nb: NbState) => nb.notebooks.find((b) => b.id === notebookIdOf(n, nb))?.name ?? "Notes";

/** Our own marks to Markdown/HTML that other apps understand. */
export function toMarkdown(text: string): string {
  return text.replace(/\+\+(.+?)\+\+/g, "<u>$1</u>").replace(/==(.+?)==/g, "<mark>$1</mark>");
}

/** One Markdown file per note, in a folder per notebook. Same titles get " (2)", " (3)". */
export function markdownFiles(notes: NoteItem[], nb: NbState, attachments: Record<string, ExportAttachment[]> = {}): ExportFile[] {
  const used = new Set<string>();
  const out: ExportFile[] = [];
  for (const n of exportable(notes)) {
    const folder = clean(nbName(n, nb)) || "Notes";
    const base = clean(noteTitle(n)) || "Untitled";
    let name = `${folder}/${base}.md`;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${folder}/${base} (${i}).md`;
    used.add(name.toLowerCase());
    const atts = attachments[n.id] ?? [];
    const head = ["---", `title: ${JSON.stringify(noteTitle(n))}`, `notebook: ${JSON.stringify(nbName(n, nb))}`, ...(n.tags?.length ? [`tags: [${n.tags.map((t) => JSON.stringify(t)).join(", ")}]`] : []), `created: ${n.createdAt}`, `updated: ${n.updatedAt}`, "---", ""].join("\n");
    const links = atts.length ? `\n\n## Attachments\n${atts.map((a) => `- [${a.name}](attachments/${clean(base)}/${clean(a.name)})`).join("\n")}\n` : "";
    out.push({ path: name, text: `${head}\n# ${noteTitle(n)}\n\n${toMarkdown(n.text)}${links}` });
  }
  return out;
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const enDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
};

export function toEnml(text: string): string {
  const lines = text.split("\n").map((raw) => {
    const l = xml(raw);
    let m: RegExpExecArray | null;
    if ((m = /^\s*- \[[xX]\]\s?(.*)$/.exec(l))) return `<div><en-todo checked="true"/>${m[1]}</div>`;
    if ((m = /^\s*- \[ \]\s?(.*)$/.exec(l))) return `<div><en-todo/>${m[1]}</div>`;
    if ((m = /^(#{1,3})\s+(.*)$/.exec(l))) return `<h${m[1].length}>${m[2]}</h${m[1].length}>`;
    if ((m = /^\s*[-*]\s+(.*)$/.exec(l))) return `<div>• ${m[1]}</div>`;
    if (!l.trim()) return "<div><br/></div>";
    return `<div>${l.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\+\+(.+?)\+\+/g, "<u>$1</u>")}</div>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE en-note SYSTEM "http://xml.evernote.com/pub/enml2.dtd"><en-note>${lines.join("")}</en-note>`;
}

export function enex(notes: NoteItem[], nb: NbState, now: Date = new Date()): string {
  const items = exportable(notes).map((n) => {
    const tags = (n.tags ?? []).map((t) => `<tag>${xml(t)}</tag>`).join("");
    return `<note><title>${xml(noteTitle(n))}</title><content><![CDATA[${toEnml(n.text).replace(/\]\]>/g, "]]]]><![CDATA[>")}]]></content><created>${enDate(n.createdAt ?? "")}</created><updated>${enDate(n.updatedAt ?? "")}</updated>${tags}<note-attributes><source>Diablo AI</source></note-attributes></note>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE en-export SYSTEM "http://xml.evernote.com/pub/evernote-export4.dtd"><en-export export-date="${enDate(now.toISOString())}" application="Diablo AI" version="10">${items.join("")}</en-export>`;
}

/** Everything in one readable text file, notebook by notebook. */
export function combinedText(notes: NoteItem[], nb: NbState): string {
  const by = new Map<string, NoteItem[]>();
  for (const n of exportable(notes)) by.set(nbName(n, nb), [...(by.get(nbName(n, nb)) ?? []), n]);
  const parts: string[] = [];
  for (const [name, list] of by) {
    parts.push(`==== ${name} ====`);
    for (const n of list) parts.push(`${noteTitle(n)}${n.tags?.length ? `   [${n.tags.join(", ")}]` : ""}\n${"-".repeat(24)}\n${n.text}`);
  }
  return parts.join("\n\n");
}
