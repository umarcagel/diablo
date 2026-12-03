/**
 * Notes are stored as plain text with a few markers, so a note still reads fine as an ordinary text file
 * (and in Google Drive): # headers, - bullets, 1. numbers, - [ ] checkboxes, > quotes, ``` code, --- dividers,
 * | tables |, **bold**, *italic*, ++underline++, ~~strike~~, ==highlight==, [text](link).
 * Everything here is pure, so it is tested without a phone.
 */

export type Inline = { t: string; b?: boolean; i?: boolean; s?: boolean; u?: boolean; m?: boolean; href?: string; note?: string };

export type Block =
  | { k: "h"; line: number; level: 1 | 2 | 3 | 4; spans: Inline[] }
  | { k: "p"; line: number; spans: Inline[] }
  | { k: "li"; line: number; ordered: boolean; n: number; depth: number; spans: Inline[] }
  | { k: "check"; line: number; done: boolean; depth: number; spans: Inline[] }
  | { k: "quote"; line: number; spans: Inline[] }
  | { k: "code"; line: number; text: string }
  | { k: "hr"; line: number }
  | { k: "table"; line: number; rows: string[][]; header: boolean }
  | { k: "gap"; line: number };

// ---------- inline ----------
const PATTERNS: { re: RegExp; kind: "wiki" | "link" | "url" | "b" | "u" | "s" | "m" | "i" }[] = [
  { re: /\[\[([^\]\n]{1,80})\]\]/, kind: "wiki" },
  { re: /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/, kind: "link" },
  { re: /https?:\/\/[^\s<>)]*[^\s<>).,;:!?]/, kind: "url" },
  { re: /\*\*(.+?)\*\*/, kind: "b" },
  { re: /\+\+(.+?)\+\+/, kind: "u" },
  { re: /~~(.+?)~~/, kind: "s" },
  { re: /==(.+?)==/, kind: "m" },
  { re: /\*([^*\s][^*]*?)\*/, kind: "i" },
];

export function parseInline(text: string, base: Omit<Inline, "t"> = {}): Inline[] {
  if (!text) return [];
  let best: { at: number; len: number; kind: (typeof PATTERNS)[number]["kind"]; m: RegExpExecArray } | null = null;
  for (const p of PATTERNS) {
    const m = p.re.exec(text);
    if (m && (best === null || m.index < best.at)) best = { at: m.index, len: m[0].length, kind: p.kind, m };
  }
  if (!best) return [{ t: text, ...base }];
  const out: Inline[] = [];
  if (best.at > 0) out.push({ t: text.slice(0, best.at), ...base });
  const { kind, m } = best;
  if (kind === "wiki") out.push({ t: m[1].trim(), ...base, note: m[1].trim() });
  else if (kind === "link") out.push({ t: m[1], ...base, href: m[2] });
  else if (kind === "url") out.push({ t: m[0], ...base, href: m[0] });
  else {
    const style = kind === "b" ? { b: true } : kind === "u" ? { u: true } : kind === "s" ? { s: true } : kind === "m" ? { m: true } : { i: true };
    out.push(...parseInline(m[1], { ...base, ...style }));
  }
  out.push(...parseInline(text.slice(best.at + best.len), base));
  return out;
}

// ---------- blocks ----------
const CHECK = /^(\s*)[-*] \[( |x|X)\] ?(.*)$/;
const BULLET = /^(\s*)[-*•] (.*)$/;
const NUMBER = /^(\s*)(\d{1,3})[.)] (.*)$/;
const HEADER = /^(#{1,4}) (.*)$/;
const HR = /^\s*(-{3,}|\*{3,}|={3,})\s*$/;
const depthOf = (indent: string) => Math.min(3, Math.floor(indent.replace(/\t/g, "  ").length / 2));

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

export function parseBlocks(text: string): Block[] {
  const lines = text.replace(/\r/g, "").split("\n");
  const out: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith("```")) {
      const body: string[] = [];
      let j = i + 1;
      while (j < lines.length && !lines[j].trim().startsWith("```")) body.push(lines[j++]);
      out.push({ k: "code", line: i, text: body.join("\n") });
      i = j;
      continue;
    }
    if (!line.trim()) {
      out.push({ k: "gap", line: i });
      continue;
    }
    if (line.trim().startsWith("|") && line.includes("|", line.indexOf("|") + 1)) {
      const rows: string[][] = [];
      let header = false;
      let j = i;
      while (j < lines.length && lines[j].trim().startsWith("|")) {
        const c = cells(lines[j]);
        if (c.length && c.every((x) => /^:?-{2,}:?$/.test(x))) header = rows.length === 1;
        else rows.push(c);
        j++;
      }
      out.push({ k: "table", line: i, rows, header });
      i = j - 1;
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = HR.exec(line))) out.push({ k: "hr", line: i });
    else if ((m = HEADER.exec(line))) out.push({ k: "h", line: i, level: m[1].length as 1 | 2 | 3 | 4, spans: parseInline(m[2]) });
    else if ((m = CHECK.exec(line))) out.push({ k: "check", line: i, done: m[2].toLowerCase() === "x", depth: depthOf(m[1]), spans: parseInline(m[3]) });
    else if ((m = BULLET.exec(line))) out.push({ k: "li", line: i, ordered: false, n: 0, depth: depthOf(m[1]), spans: parseInline(m[2]) });
    else if ((m = NUMBER.exec(line))) out.push({ k: "li", line: i, ordered: true, n: Number(m[2]), depth: depthOf(m[1]), spans: parseInline(m[3]) });
    else if (line.startsWith("> ") || line === ">") out.push({ k: "quote", line: i, spans: parseInline(line.replace(/^>\s?/, "")) });
    else out.push({ k: "p", line: i, spans: parseInline(line) });
  }
  return out;
}

/** Ticks or unticks the checkbox on one line. */
export function toggleCheck(text: string, line: number): string {
  const lines = text.split("\n");
  const m = lines[line] ? CHECK.exec(lines[line]) : null;
  if (!m) return text;
  lines[line] = `${m[1]}- [${m[2] === " " ? "x" : " "}] ${m[3]}`;
  return lines.join("\n");
}

// ---------- plain views ----------
const stripInline = (s: string) =>
  s
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\+\+(.+?)\+\+/g, "$1")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/==(.+?)==/g, "$1")
    .replace(/\*([^*\s][^*]*?)\*/g, "$1");

export function plainLine(line: string): string {
  let l = line.replace(HEADER, "$2").replace(CHECK, "$3").replace(BULLET, "$2").replace(NUMBER, "$3").replace(/^>\s?/, "");
  if (HR.test(line) || line.trim().startsWith("```")) return "";
  if (line.trim().startsWith("|")) l = cells(line).filter((c) => c && !/^:?-{2,}:?$/.test(c)).join(", ");
  return stripInline(l).trim();
}

/** The note without any markers, as words only. */
export function plainText(text: string): string {
  return text.split("\n").map(plainLine).filter(Boolean).join("\n");
}

/** A short grey preview for the note list. If the first line is serving as the title, it is left out. */
export function snippetOf(note: { title?: string; text: string }, max = 160): string {
  const lines = note.text.split("\n");
  let start = 0;
  if (!note.title?.trim()) {
    while (start < lines.length && !lines[start].trim()) start++;
    start++;
  }
  const body = lines.slice(start).map(plainLine).filter(Boolean).join(" ");
  return body.length > max ? `${body.slice(0, max - 1).trimEnd()}…` : body;
}

export type Heading = { level: number; text: string; line: number };
export function headings(text: string): Heading[] {
  return parseBlocks(text)
    .filter((b): b is Extract<Block, { k: "h" }> => b.k === "h")
    .map((b) => ({ level: b.level, text: b.spans.map((s) => s.t).join(""), line: b.line }));
}

// ---------- editing ----------
export type Sel = { text: string; start: number; end: number };

/** Bold, italic and the other marks: wraps the selection, or unwraps it if it is already wrapped. */
export function toggleInline(v: Sel, mark: "**" | "*" | "++" | "~~" | "=="): Sel {
  const { text, start, end } = v;
  const n = mark.length;
  if (start === end) {
    return { text: text.slice(0, start) + mark + mark + text.slice(end), start: start + n, end: start + n };
  }
  const before = text.slice(Math.max(0, start - n), start);
  const after = text.slice(end, end + n);
  if (before === mark && after === mark) {
    return { text: text.slice(0, start - n) + text.slice(start, end) + text.slice(end + n), start: start - n, end: end - n };
  }
  const inner = text.slice(start, end);
  if (inner.length > 2 * n && inner.startsWith(mark) && inner.endsWith(mark)) {
    const core = inner.slice(n, inner.length - n);
    return { text: text.slice(0, start) + core + text.slice(end), start, end: start + core.length };
  }
  return { text: text.slice(0, start) + mark + inner + mark + text.slice(end), start: start + n, end: end + n };
}

export type LineKind = "h1" | "h2" | "h3" | "bullet" | "number" | "check" | "quote";
const PREFIX = /^(\s*)(#{1,4} |[-*•] \[[ xX]\] ?|[-*•] |\d{1,3}[.)] |> ?)/;
const prefixFor = (kind: LineKind, i: number) =>
  kind === "h1" ? "# " : kind === "h2" ? "## " : kind === "h3" ? "### " : kind === "bullet" ? "- " : kind === "number" ? `${i + 1}. ` : kind === "check" ? "- [ ] " : "> ";
const hasKind = (line: string, kind: LineKind) =>
  kind === "h1" ? /^# /.test(line) : kind === "h2" ? /^## /.test(line) : kind === "h3" ? /^### /.test(line)
  : kind === "bullet" ? /^\s*[-*•] (?!\[[ xX]\])/.test(line) : kind === "number" ? /^\s*\d{1,3}[.)] /.test(line)
  : kind === "check" ? /^\s*[-*•] \[[ xX]\]/.test(line) : /^> ?/.test(line);

/** Turns the lines under the cursor into a header, list or quote, or back into plain lines if they already are one. */
export function toggleLine(v: Sel, kind: LineKind | "plain"): Sel {
  const { text } = v;
  const from = text.lastIndexOf("\n", Math.max(0, v.start - 1)) + 1;
  const toRaw = text.indexOf("\n", v.end);
  const to = toRaw < 0 ? text.length : toRaw;
  const lines = text.slice(from, to).split("\n");
  const allHave = kind !== "plain" && lines.every((l) => hasKind(l, kind));
  const out = lines.map((l, i) => {
    const bare = l.replace(PREFIX, "$1");
    if (kind === "plain" || allHave) return bare;
    return prefixFor(kind, i) + bare.trimStart();
  });
  const joined = out.join("\n");
  const next = text.slice(0, from) + joined + text.slice(to);
  const delta = joined.length - (to - from);
  return { text: next, start: Math.max(from, v.start + (out[0].length - lines[0].length)), end: Math.max(from, v.end + delta) };
}

export type BlockKind = "hr" | "code" | "table" | "quote";
/** Puts a divider, code block or table on its own lines at the cursor. */
export function insertBlock(v: Sel, kind: Exclude<BlockKind, "quote">): Sel {
  const { text, start } = v;
  const lead = start > 0 && text[start - 1] !== "\n" ? "\n" : "";
  const piece = kind === "hr" ? "---\n" : kind === "code" ? "```\n\n```\n" : "| Column 1 | Column 2 |\n| --- | --- |\n|  |  |\n";
  const next = text.slice(0, v.start) + lead + piece + text.slice(v.end);
  const cursor = kind === "code" ? start + lead.length + 4 : kind === "table" ? start + lead.length + 2 : start + lead.length + piece.length;
  return { text: next, start: cursor, end: cursor };
}

/**
 * Called after every keystroke with the text before and after. Continues lists when you press Enter
 * (an empty item ends the list) and turns "[] " into a checkbox. Returns null when nothing special applies.
 */
export function onTyping(prev: string, next: string): { text: string; cursor: number } | null {
  if (next.length !== prev.length + 1) return null;
  let p = 0;
  while (p < prev.length && prev[p] === next[p]) p++;
  const ins = next[p];
  const lineStart = prev.lastIndexOf("\n", p - 1) + 1;
  const before = prev.slice(lineStart, p);
  if (ins === " ") {
    const m = /^(\s*)\[( |x|X)?\]$/.exec(before);
    if (m) {
      const box = `${m[1]}- [${(m[2] ?? " ").toLowerCase() === "x" ? "x" : " "}] `;
      const text = prev.slice(0, lineStart) + box + prev.slice(p);
      return { text, cursor: lineStart + box.length };
    }
    return null;
  }
  if (ins !== "\n") return null;
  if (/^\s*(\*{3}|={3})$/.test(before)) {
    const text = `${prev.slice(0, lineStart)}---\n${prev.slice(p)}`;
    return { text, cursor: lineStart + 4 };
  }
  const m = /^(\s*)(?:([-*•]) \[[ xX]\] ?|([-*•]) |(\d{1,3})([.)]) |(> ?))(.*)$/.exec(before);
  if (!m) return null;
  const [, indent, , , num, dot, quote, rest] = m;
  if (!rest.trim() && !quote) {
    // an empty item: end the list
    return { text: prev.slice(0, lineStart) + prev.slice(p), cursor: lineStart };
  }
  const marker = /\[[ xX]\]/.test(before) ? `${indent}- [ ] ` : quote ? "> " : num ? `${indent}${Number(num) + 1}${dot} ` : `${indent}- `;
  const text = `${prev.slice(0, p)}\n${marker}${prev.slice(p)}`;
  return { text, cursor: p + 1 + marker.length };
}
