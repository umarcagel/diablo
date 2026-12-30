import { docKind } from "./docs";
import { videoIdOf } from "./saved-videos";

/** What was shared to Diablo and what can be done with it. Pure logic; shared content is data, never instructions. */
export type SharedFile = { path: string; name: string; mime: string; size: number; /** Folder the file sits in when a whole folder is sent ("Trip/Day 1"). */ rel?: string; /** When it was last changed: lets an interrupted send carry on safely. */ mt?: number };
export type SharePayload = { text: string; subject: string; files: SharedFile[]; /** True when the person chose "Open with Diablo" on a file, instead of sharing it. */ view?: boolean };

export type ShareKind = "link" | "text" | "images" | "pdf" | "mixed" | "other";
export type ShareAction = "note" | "task" | "read" | "ask" | "pdf-maker" | "attach" | "video" | "phone";

export function parseShare(raw: string): SharePayload | null {
  try {
    const o = JSON.parse(raw);
    if (!o || typeof o !== "object") return null;
    const files: SharedFile[] = Array.isArray(o.files)
      ? o.files
          .filter((f: unknown) => f && typeof (f as SharedFile).path === "string" && /^(file|content):\/\//.test((f as SharedFile).path))
          .map((f: SharedFile) => ({ path: f.path, name: String(f.name ?? "file").slice(0, 120), mime: String(f.mime ?? ""), size: Number(f.size) || 0 }))
      : [];
    const text = typeof o.text === "string" ? o.text : "";
    if (!text.trim() && !files.length) return null;
    return { text, subject: typeof o.subject === "string" ? o.subject : "", files, ...(o.view === true ? { view: true } : {}) };
  } catch {
    return null;
  }
}

export const isImage = (f: SharedFile) => f.mime.startsWith("image/") || /\.(jpe?g|png|webp|heic)$/i.test(f.name);
export const isPdf = (f: SharedFile) => f.mime === "application/pdf" || /\.pdf$/i.test(f.name);

/** The first web address in the shared text, if the text is mostly just a link. */
export function linkIn(text: string): string | null {
  const m = /https?:\/\/[^\s]+/i.exec(text);
  if (!m) return null;
  const rest = text.replace(m[0], "").trim();
  return rest.length <= 200 ? m[0].replace(/[).,;]+$/, "") : null;
}

export function classify(p: SharePayload): ShareKind {
  const imgs = p.files.filter(isImage).length;
  const pdfs = p.files.filter(isPdf).length;
  if (p.files.length) {
    if (imgs === p.files.length) return "images";
    if (pdfs === p.files.length) return "pdf";
    return imgs || pdfs ? "mixed" : "other";
  }
  return linkIn(p.text) ? "link" : "text";
}

export function actionsFor(kind: ShareKind, p: SharePayload, opts: { phone?: boolean } = {}): { action: ShareAction; label: string }[] {
  const base = baseActions(kind, p);
  return opts.phone ? [...base, { action: "phone", label: "Send to my other phone" }] : base;
}

function baseActions(kind: ShareKind, p: SharePayload): { action: ShareAction; label: string }[] {
  switch (kind) {
    case "link":
      return [
        ...(videoIdOf(linkIn(p.text)) ? [{ action: "video" as const, label: "Save video" }] : []),
        { action: "read", label: "Read it aloud" },
        { action: "ask", label: "Ask Diablo about it" },
        { action: "note", label: "Save as a note" },
        { action: "task", label: "Add as a task" },
      ];
    case "text":
      return [
        { action: "note", label: "Save as a note" },
        { action: "task", label: "Add as a task" },
        { action: "read", label: "Read it aloud" },
        { action: "ask", label: "Ask Diablo about it" },
      ];
    case "images":
      return [
        { action: "pdf-maker", label: p.files.length === 1 ? "Make a PDF" : `Make one PDF from ${p.files.length} pictures` },
        { action: "attach", label: "Show to Diablo (first 4)" },
        { action: "note", label: "Keep in a note" },
      ];
    case "pdf":
      return [
        { action: "read", label: "Read it aloud" },
        { action: "attach", label: "Show to Diablo (first 4)" },
        { action: "note", label: "Keep in a note" },
      ];
    case "mixed":
      return [{ action: "pdf-maker", label: "Make a PDF from the pictures" }, { action: "attach", label: "Show to Diablo (first 4)" }, { action: "note", label: "Keep in a note" }];
    default:
      return [];
  }
}

export function shareTitle(kind: ShareKind, p: SharePayload): string {
  switch (kind) {
    case "link":
      return "A link was shared";
    case "text":
      return "Some text was shared";
    case "images":
      return p.files.length === 1 ? "A picture was shared" : `${p.files.length} pictures were shared`;
    case "pdf":
      return p.files.length === 1 ? "A PDF was shared" : `${p.files.length} PDFs were shared`;
    case "mixed":
      return `${p.files.length} files were shared`;
    default:
      return p.files.length === 1 ? "A file was shared" : `${p.files.length} files were shared`;
  }
}

/** Short title and body for a note made from shared text. */
export function noteFromShare(p: SharePayload): { title: string; text: string } {
  const text = p.text.trim();
  const title = (p.subject.trim() || text.split("\n")[0] || p.files[0]?.name.replace(/\.[^.]+$/, "") || "").replace(/\s+/g, " ").slice(0, 80) || "Shared";
  return { title, text };
}

export function taskTitleFromShare(p: SharePayload): string {
  return (p.subject.trim() || p.text.trim().split("\n")[0]).replace(/\s+/g, " ").slice(0, 200);
}

const sizeText = (n: number): string => (n >= 1073741824 ? `${(n / 1073741824).toFixed(1)} GB` : n >= 1048576 ? `${Math.round(n / 1048576)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);

/** "3 files · 1.4 GB" (or the file's name when there is one file, "a link" / "text" when there are no files). */
export function shareSummary(p: SharePayload): string {
  const n = p.files.length;
  if (!n) return linkIn(p.text) ? "A link" : "Some text";
  const total = p.files.reduce((a, f) => a + (f.size > 0 ? f.size : 0), 0);
  const size = total > 0 ? ` · ${sizeText(total)}` : "";
  return n === 1 ? `${p.files[0].name}${size}` : `${n} files${size}`;
}

/** Files shared from another app go straight to "Send to" when at least one phone or PC is connected. Text and links keep the usual menu. */
export const picksDeviceFirst = (p: SharePayload, devices: number): boolean => p.files.length > 0 && devices > 0;

export type OpenRoute = "viewer" | "music" | "notes" | "doc" | "share";
const NOTE_NAME = /\.(enex|md|markdown|html?|txt)$/i;
/** What "Open with Diablo" does with one file. Pictures and videos open in the viewer, music in the player, note files start an import; everything else shows the usual share choices. */
export function routeOpened(f: SharedFile): OpenRoute {
  const n = f.name.toLowerCase();
  if (NOTE_NAME.test(n) || /\.zip$/.test(n)) return "notes";
  if (f.mime.startsWith("image/") || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/.test(n)) return "viewer";
  if (f.mime.startsWith("video/") || /\.(mp4|mkv|webm|3gp|mov|avi|m4v)$/.test(n)) return "viewer";
  if (f.mime.startsWith("audio/") || /\.(mp3|m4a|aac|wav|ogg|opus|flac|amr)$/.test(n)) return "music";
  if (docKind(f.name)) return "doc";
  return "share";
}
