/** Turns Evernote exports (.enex), Markdown, HTML and text files into notes. Pure; reading the files happens elsewhere. */
export type ImportedNote = { title: string; text: string; tags: string[]; created?: string };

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
    out.push({ title: title.slice(0, 120), text: text.slice(0, 20000), tags: tags.slice(0, 30), created: enexDate(pick(n, "created")) });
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
    return [{ title: title.slice(0, 120), text: htmlToText(body.replace(/<title[\s\S]*?<\/title>/i, "")).slice(0, 20000), tags: [] }];
  }
  if (ext === "md" || ext === "markdown" || ext === "txt" || ext === "text") {
    let text = content.replace(/^﻿/, "").replace(/^---\n[\s\S]*?\n---\n/, "").trim();
    let title = baseName(name);
    const h = /^#\s+(.+)\n?/.exec(text);
    if (h) {
      title = h[1].trim();
      text = text.slice(h[0].length).trim();
    }
    return text ? [{ title: title.slice(0, 120), text: text.slice(0, 20000), tags: [] }] : [];
  }
  return [];
}

/** Reads a big Evernote export piece by piece: attachments (the huge part) are dropped as they pass, finished notes are handed back. */
export class EnexStream {
  private buf = "";
  private cur = "";
  private inRes = false;
  /** Feed the next piece of the file; returns the notes that are now complete. */
  push(chunk: string): ImportedNote[] {
    this.buf += chunk;
    for (;;) {
      if (this.inRes) {
        const i = this.buf.indexOf("</resource>");
        if (i < 0) {
          this.buf = this.buf.slice(-12);
          break;
        }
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
    }
    return this.take();
  }
  /** Call after the last piece. */
  end(): ImportedNote[] {
    if (!this.inRes) this.cur += this.buf;
    this.buf = "";
    return this.take();
  }
  private take(): ImportedNote[] {
    const out: ImportedNote[] = [];
    for (;;) {
      const e = this.cur.indexOf("</note>");
      if (e < 0) break;
      out.push(...parseEnex(this.cur.slice(0, e + 7)));
      this.cur = this.cur.slice(e + 7);
    }
    return out;
  }
}
