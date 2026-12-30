/** The plain-words result of importing notes, and which files count as note files. Pure, unit tested. */
export type ImportReport = { notes: number; files: number; skipped: string[]; attachments: number; duplicates: number; attachmentsFailed?: number; tooBig?: number };

export const NOTE_FILE_RE = /\.(enex|md|markdown|html?|txt)$/i;
export const isNoteFile = (name: string): boolean => NOTE_FILE_RE.test(name);

/** The plain-words result of an import. Pure text so it can be tested. */
export function importSummary(r: ImportReport): { title: string; body: string } {
  const s = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const lines: string[] = [];
  if (r.attachments) lines.push(`${s(r.attachments, "attachment")} saved; the words inside pictures are being read in the background.`);
  if (r.attachmentsFailed) lines.push(`${s(r.attachmentsFailed, "attachment")} could not be saved (the notes themselves are kept). The reason is in the activity log.`);
  if (r.tooBig) lines.push(`${s(r.tooBig, "attachment")} were too big for this phone to copy. Each note says which one was left out.`);
  if (r.duplicates) lines.push(`${s(r.duplicates, "note")} were already here and were skipped, so running it again is safe.`);
  if (r.skipped.length) lines.push(`Could not use: ${r.skipped.slice(0, 5).join("; ")}${r.skipped.length > 5 ? ` and ${r.skipped.length - 5} more` : ""}.`);
  if (!r.notes && !lines.length) lines.push("Diablo can import Evernote (.enex), Markdown, HTML, text and zip files of notes.");
  return { title: r.notes ? `Imported ${s(r.notes, "note")}` : "Nothing imported", body: lines.join("\n\n") };
}

