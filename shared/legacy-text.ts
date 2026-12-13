/**
 * A basic way to read the older Word (.doc), Excel (.xls) and PowerPoint (.ppt) files: it pulls out the text it can find.
 * There is no formatting, tables become plain lines, and a few stray words from the file's own housekeeping can slip in.
 * Pure logic, so it is tested in Node.
 */
export const LEGACY_EXT = ["doc", "xls", "ppt"] as const;
export const isLegacyOffice = (name: string): boolean => (LEGACY_EXT as readonly string[]).includes((name.toLowerCase().split(".").pop() ?? ""));
export const LEGACY_MAX_BYTES = 12 * 1024 * 1024;

const NOISE = /^(root entry|summaryinformation|documentsummaryinformation|compobj|worddocument|microsoft (office )?(word|excel|powerpoint)|normal\.dotm?|times new roman|arial|calibri|cambria|courier new|symbol|tahoma|verdana|wingdings|\w+ (sheet|worksheet)|workbook|currentuser|pictures|powerpoint document|office theme|default design|click to edit|biff\d|objectpool|1table|0table|data|macros|vba|_vba_project)\b/i;

const isTextByte = (b: number): boolean => (b >= 0x20 && b <= 0x7e) || b === 0x09 || b === 0x0a || b === 0x0d || b === 0x0b || (b >= 0xc0 && b <= 0xff);

function good(run: string): boolean {
  const t = run.trim();
  if (t.length < 4) return false;
  let letters = 0;
  for (const ch of t) if (/\p{L}/u.test(ch)) letters++;
  if (letters / t.length < 0.55) return false;
  if (!/\s/.test(t) && t.length < 12) return false; // a lone short "word" is usually the file's own housekeeping
  return !NOISE.test(t);
}

/** Runs of readable text in the file, in the order they appear. */
export function extractLegacyText(bytes: Uint8Array): string[] {
  const found: { at: number; text: string }[] = [];
  // Text kept as two bytes per letter (UTF-16)
  let start = -1;
  let buf: number[] = [];
  const flushWide = () => {
    if (buf.length >= 4) found.push({ at: start, text: String.fromCharCode(...buf) });
    buf = [];
    start = -1;
  };
  for (let i = 0; i + 1 < bytes.length; i += 1) {
    const lo = bytes[i];
    const hi = bytes[i + 1];
    if (hi === 0 && isTextByte(lo) && lo < 0x7f) {
      if (start < 0) start = i;
      buf.push(lo);
      i += 1;
    } else if (buf.length) flushWide();
  }
  if (buf.length) flushWide();
  // Text kept as one byte per letter
  let s = -1;
  let cur: number[] = [];
  const flushNarrow = () => {
    if (cur.length >= 8) found.push({ at: s, text: String.fromCharCode(...cur) });
    cur = [];
    s = -1;
  };
  for (let i = 0; i < bytes.length; i++) {
    if (isTextByte(bytes[i])) {
      if (s < 0) s = i;
      cur.push(bytes[i]);
    } else if (cur.length) flushNarrow();
  }
  if (cur.length) flushNarrow();

  found.sort((a, b) => a.at - b.at);
  const out: string[] = [];
  for (const f of found) {
    for (const part of f.text.split(/[\r\u000b]+/)) {
      const t = part.replace(/[\t ]+/g, " ").trim();
      if (!good(t)) continue;
      if (out[out.length - 1] === t) continue;
      out.push(t);
      if (out.length >= 20000) return out;
    }
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  const table = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const lookup = new Uint8Array(256).fill(255);
  for (let i = 0; i < table.length; i++) lookup[table.charCodeAt(i)] = i;
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = lookup[clean.charCodeAt(i)];
    const b = lookup[clean.charCodeAt(i + 1)];
    const c = i + 2 < clean.length ? lookup[clean.charCodeAt(i + 2)] : 0;
    const d = i + 3 < clean.length ? lookup[clean.charCodeAt(i + 3)] : 0;
    out[o++] = (a << 2) | (b >> 4);
    if (i + 2 < clean.length) out[o++] = ((b & 15) << 4) | (c >> 2);
    if (i + 3 < clean.length) out[o++] = ((c & 3) << 6) | d;
  }
  return out.subarray(0, o);
}
