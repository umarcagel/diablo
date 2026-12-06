/** Planning an import from a .zip of notes (Inkpad "Standard Files" and similar): which files are notes, which are attachments, and which notebook each belongs to. Pure, so it can be tested. */
export type ZipNote = { path: string; title: string; notebook: string | null; kind: "text" | "html"; attachments: string[] };
export type ZipPlan = { notes: ZipNote[]; strayFiles: string[]; archiveOnly: boolean; skipped: number };

const TEXT = /\.(txt|md|markdown|text)$/i;
const HTML = /\.(html?|xhtml)$/i;
const MEDIA = /\.(jpe?g|png|gif|webp|bmp|pdf|m4a|mp3|wav|amr|aac|mp4|3gp)$/i;
const OPAQUE = /\.(json|db|sqlite|xml|bak|dat)$/i;

const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const stem = (n: string) => n.replace(/\.[^.]+$/, "");
const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

export function planZip(allPaths: string[]): ZipPlan {
  const paths = allPaths.filter((p) => p && !p.startsWith("__MACOSX/") && !base(p).startsWith(".") && !p.endsWith("/"));
  // A single wrapper folder around everything is not a notebook.
  const firsts = new Set(paths.map((p) => p.split("/")[0]));
  const wrapped = firsts.size === 1 && paths.every((p) => p.includes("/"));
  const rel = (p: string) => (wrapped ? p.slice(p.indexOf("/") + 1) : p);

  const notePaths = paths.filter((p) => TEXT.test(p) || HTML.test(p));
  const media = paths.filter((p) => MEDIA.test(p));
  const used = new Set<string>();
  const notes: ZipNote[] = notePaths.map((p) => {
    const r = rel(p);
    const dir = dirOf(r);
    const name = stem(base(p));
    const attachments = media.filter((m) => {
      const mr = rel(m);
      const md = dirOf(mr);
      const sameStem = stem(base(m)) === name && md === dir;
      const inOwnFolder = md === (dir ? `${dir}/${name}` : name) || md === (dir ? `${dir}/${name}_files` : `${name}_files`) || md === (dir ? `${dir}/${name}_attachments` : `${name}_attachments`);
      return sameStem || inOwnFolder;
    });
    attachments.forEach((a) => used.add(a));
    // Notebook: the first folder above the file, ignoring an attachment-style folder.
    const notebook = dir ? dir.split("/")[0] : null;
    return { path: p, title: name, notebook, kind: HTML.test(p) ? "html" : "text", attachments };
  });
  const strayFiles = media.filter((m) => !used.has(m));
  const archiveOnly = notes.length === 0 && paths.some((p) => OPAQUE.test(p));
  return { notes, strayFiles, archiveOnly, skipped: paths.length - notes.length - media.length };
}

export const mimeFor = (name: string): string => {
  const e = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  const m: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", pdf: "application/pdf", m4a: "audio/mp4", mp3: "audio/mpeg", wav: "audio/wav", amr: "audio/amr", aac: "audio/aac", mp4: "video/mp4", "3gp": "video/3gpp" };
  return m[e] ?? "application/octet-stream";
};
