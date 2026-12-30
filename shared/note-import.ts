/** Turns Evernote exports (.enex), Markdown, HTML and text files into notes. Pure; reading the files happens elsewhere. */
export type ImportedFile = { name: string; mime: string; data: string };
export type ImportedNote = { title: string; text: string; tags: string[]; created?: string; files?: ImportedFile[] };
export type EnexAttachments = "none" | "images" | "all";

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}

/** Evernote (ENML) or plain HTML to the note's own text format. */
export function htmlToText(html: string): string {
  let s = html
    .replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>/gi, "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<en-todo\s+checked="true"\s*\/?>/gi, "\n- [x] ")
    .replace(/<en-todo[^>]*\/?>/gi, "\n- [ ] ")
    .replace(/<en-media[^>]*\/?>/gi, "")
    .replace(/<h([1-6])[^>]*>/gi, (_m, n: string) => `\n${"#".repeat(Math.min(3, Number(n)))} `)
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<hr[^>]*>/gi, "\n---\n")
    .replace(/<(b|strong)[^>]*>/gi, "**").replace(/<\/(b|strong)>/gi, "**")
    .replace(/<(i|em)[^>]*>/gi, "*").replace(/<\/(i|em)>/gi, "*")
    .replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => (/^https?:/i.test(href) ? `[${label.replace(/<[^>]+>/g, "")}](${href})` : label))
    .replace(/<br\s*\/?>|<\/(div|p|tr|h[1-6]|ul|ol|blockquote)>|<(div|p|tr|ul|ol|blockquote)[^>]*>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " | ")
    .replace(/<[^>]+>/g, "");
  s = decodeEntities(s)
    .replace(/ /g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return s;
}

const pick = (xml: string, tag: string): string => {
  const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i").exec(xml);
  if (!m) return "";
  return decodeEntities(m[1].replace(/^\s*<!\[CDATA\[/, "").replace(/\]\]>\s*$/, "")).trim();
};
const enexDate = (s: string): string | undefined => {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s.trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.000Z` : undefined;
};

export function parseEnex(xml: string): ImportedNote[] {
  const out: ImportedNote[] = [];
  const re = /<note>([\s\S]*?)<\/note>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const n = m[1];
    const content = /<content[^>]*>([\s\S]*?)<\/content>/i.exec(n)?.[1] ?? "";
    const raw = content.replace(/^\s*<!\[CDATA\[/, "").replace(/\]\]>\s*$/, "");
    const text = htmlToText(raw.includes("&lt;") && !raw.includes("<div") && !raw.includes("<en-note") ? decodeEntities(raw) : raw);
    const tags = [...n.matchAll(/<tag>([\s\S]*?)<\/tag>/gi)].map((t) => decodeEntities(t[1]).trim()).filter(Boolean);
    const title = pick(n, "title") || text.split("\n")[0]?.slice(0, 80) || "Untitled";
    if (!title && !text) continue;
    out.push({ title: title.slice(0, 120), text: text, tags: tags.slice(0, 30), created: enexDate(pick(n, "created")) });
  }
  return out;
}

const baseName = (name: string) => name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim() || "Imported note";

/** One file in, any number of notes out. Unknown kinds give nothing. */
export function importFile(name: string, content: string): ImportedNote[] {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (ext === "enex") return parseEnex(content);
  if (ext === "html" || ext === "htm") {
    const title = decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(content)?.[1] ?? "").trim() || baseName(name);
    const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(content)?.[1] ?? content;
    return [{ title: title.slice(0, 120), text: htmlToText(body.replace(/<title[\s\S]*?<\/title>/i, "")), tags: [] }];
  }
  if (ext === "md" || ext === "markdown" || ext === "txt" || ext === "text") {
    let text = content.replace(/^﻿/, "").replace(/^---\n[\s\S]*?\n---\n/, "").trim();
    let title = baseName(name);
    const h = /^#\s+(.+)\n?/.exec(text);
    if (h) {
      title = h[1].trim();
      text = text.slice(h[0].length).trim();
    }
    return text ? [{ title: title.slice(0, 120), text: text, tags: [] }] : [];
  }
  return [];
}

/** The most text of one attachment held in memory at once (about 80 MB of file). Bigger ones are not copied; the note says so. */
const RES_CAP = 110 * 1024 * 1024;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp", "application/pdf": "pdf", "audio/mpeg": "mp3", "audio/amr": "amr", "audio/wav": "wav", "audio/aac": "aac", "audio/mp4": "m4a" };

/** Reads a big Evernote export piece by piece. Attachments are dropped as they pass (mode "none"), or kept as base64 text to be saved as files. */
export class EnexStream {
  private buf = "";
  private cur = "";
  private inRes = false;
  private res = "";
  private overflow = false;
  private overflowChars = 0;
  /** How many attachments were too big to copy (the note itself is kept and says so). */
  skippedBig = 0;
  private store = new Map<number, ImportedFile>();
  private next = 0;
  constructor(private mode: EnexAttachments = "none") {}
  /** Feed the next piece of the file; returns the notes that are now complete. */
  push(chunk: string): ImportedNote[] {
    this.buf += chunk;
    for (;;) {
      if (this.inRes) {
        const i = this.buf.indexOf("</resource>");
        if (i < 0) {
          const keep = Math.min(12, this.buf.length);
          this.add(this.buf.slice(0, this.buf.length - keep));
          this.buf = this.buf.slice(this.buf.length - keep);
          break;
        }
        this.add(this.buf.slice(0, i));
        this.finishRes();
        this.buf = this.buf.slice(i + 11);
        this.inRes = false;
        continue;
      }
      const r = this.buf.indexOf("<resource");
      if (r < 0) {
        const keep = Math.min(10, this.buf.length);
        this.cur += this.buf.slice(0, this.buf.length - keep);
        this.buf = this.buf.slice(this.buf.length - keep);
        break;
      }
      this.cur += this.buf.slice(0, r);
      this.buf = this.buf.slice(r);
      this.inRes = true;
      this.res = "";
      this.overflow = false;
      this.overflowChars = 0;
    }
    return this.take();
  }
  /** Call after the last piece. */
  end(): ImportedNote[] {
    if (!this.inRes) this.cur += this.buf;
    this.buf = "";
    return this.take();
  }
  private add(text: string) {
    if (this.mode === "none") return;
    if (this.overflow) { this.overflowChars += text.length; return; }
    if (this.res.length + text.length > RES_CAP) {
      this.overflow = true;
      this.overflowChars = this.res.length + text.length;
      this.res = "";
      return;
    }
    this.res += text;
  }
  private finishRes() {
    const r = this.res;
    this.res = "";
    if (this.mode !== "none" && this.overflow) {
      this.skippedBig++;
      this.cur += `<!--big:${Math.round((this.overflowChars * 0.75) / 1048576)}-->`;
      return;
    }
    if (this.mode === "none") return;
    const mime = (/<mime>([\s\S]*?)<\/mime>/i.exec(r)?.[1] ?? "").trim().toLowerCase();
    if (this.mode === "images" && !mime.startsWith("image/")) return;
    const data = (/<data[^>]*>([\s\S]*?)<\/data>/i.exec(r)?.[1] ?? "").replace(/\s+/g, "");
    if (!data) return;
    const given = decodeEntities(/<file-name>([\s\S]*?)<\/file-name>/i.exec(r)?.[1] ?? "").trim();
    const name = given || `attachment-${this.next + 1}.${EXT[mime] ?? (mime.split("/")[1] || "bin").replace(/[^a-z0-9]/g, "").slice(0, 5)}`;
    this.store.set(this.next, { name, mime: mime || "application/octet-stream", data });
    this.cur += `<!--res:${this.next}-->`;
    this.next++;
  }
  private take(): ImportedNote[] {
    const out: ImportedNote[] = [];
    for (;;) {
      const e = this.cur.indexOf("</note>");
      if (e < 0) break;
      const piece = this.cur.slice(0, e + 7);
      this.cur = this.cur.slice(e + 7);
      const files: ImportedFile[] = [];
      for (const m of piece.matchAll(/<!--res:(\d+)-->/g)) {
        const f = this.store.get(Number(m[1]));
        if (f) files.push(f);
        this.store.delete(Number(m[1]));
      }
      const notes = parseEnex(piece);
      if (notes[0] && files.length) notes[0].files = files;
      const big = [...piece.matchAll(/<!--big:(\d+)-->/g)].map((m) => Number(m[1]));
      if (notes[0] && big.length) notes[0].text += `\n\n${big.map((mb) => `[An attachment of about ${mb} MB was too big for this phone to copy and was left out.]`).join("\n")}`;
      out.push(...notes);
    }
    return out;
  }
}
