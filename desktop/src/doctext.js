'use strict';
// Reads the words out of a file so Diablo can summarise it. Plain text, Word (.docx) and a best effort for PDFs. No extra libraries.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const TEXT = new Set(['.txt', '.md', '.csv', '.json', '.log', '.html', '.htm', '.xml', '.rtf', '.ini']);

/** Finds one file inside a zip (a .docx is a zip) and returns its bytes. */
function zipEntry(buf, wanted) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return null;
  let off = buf.readUInt32LE(eocd + 16); const n = buf.readUInt16LE(eocd + 10);
  for (let k = 0; k < n; k++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(off + 10); const csize = buf.readUInt32LE(off + 20);
    const nlen = buf.readUInt16LE(off + 28); const elen = buf.readUInt16LE(off + 30); const clen = buf.readUInt16LE(off + 32);
    const lho = buf.readUInt32LE(off + 42); const name = buf.toString('utf8', off + 46, off + 46 + nlen);
    if (name === wanted) {
      const ln = buf.readUInt16LE(lho + 26); const le = buf.readUInt16LE(lho + 28); const start = lho + 30 + ln + le;
      const data = buf.subarray(start, start + csize);
      return method === 0 ? data : method === 8 ? zlib.inflateRawSync(data) : null;
    }
    off += 46 + nlen + elen + clen;
  }
  return null;
}

const decodeXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function docxText(buf) {
  const x = zipEntry(buf, 'word/document.xml'); if (!x) return null;
  return decodeXml(x.toString('utf8').replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '')).replace(/\n{3,}/g, '\n\n').trim();
}

function pdfText(buf) {
  const out = []; const s = buf.toString('latin1'); const re = /stream\r?\n/g; let m;
  const unesc = (t) => t.replace(/\\([nrt()\\])/g, (a, c) => ({ n: '\n', r: '', t: '\t', '(': '(', ')': ')', '\\': '\\' }[c]));
  while ((m = re.exec(s))) {
    const end = s.indexOf('endstream', m.index); if (end < 0) break;
    let data = Buffer.from(s.slice(m.index + m[0].length, end), 'latin1');
    try { data = zlib.inflateSync(data); } catch (e) { continue; }
    const t = data.toString('latin1');
    for (const b of t.matchAll(/\[((?:[^\]\\]|\\.)*)\]\s*TJ|\(((?:[^)\\]|\\.)*)\)\s*Tj/g)) {
      if (b[1] !== undefined) out.push([...b[1].matchAll(/\(((?:[^)\\]|\\.)*)\)/g)].map((p) => unesc(p[1])).join(''));
      else out.push(unesc(b[2]));
      if (out.length > 20000) break;
    }
  }
  const text = out.join('\n').replace(/[^\x09\x0a\x20-\x7e\u00a0-\u024f]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return text.length >= 40 ? text : null;
}

/** { ok, text } or { ok:false, error } */
function readText(file, max = 60000) {
  const ext = path.extname(file).toLowerCase();
  let st; try { st = fs.statSync(file); } catch (e) { return { ok: false, error: 'I could not find that file.' }; }
  if (!st.isFile()) return { ok: false, error: 'That is a folder, not a file.' };
  if (st.size > 40 * 1048576) return { ok: false, error: 'That file is too big to read (over 40 MB).' };
  try {
    let t = null;
    if (TEXT.has(ext)) t = fs.readFileSync(file, 'utf8').replace(/<[^>]+>/g, ' ');
    else if (ext === '.docx') t = docxText(fs.readFileSync(file));
    else if (ext === '.pdf') { t = pdfText(fs.readFileSync(file)); if (!t) return { ok: false, error: 'I could not read the words in this PDF. It may be a scan or a picture.' }; }
    else return { ok: false, error: 'I can read text, Word (.docx) and PDF files for now.' };
    if (!t || !t.trim()) return { ok: false, error: 'That file seems to be empty.' };
    return { ok: true, text: t.slice(0, max), cut: t.length > max };
  } catch (e) { return { ok: false, error: 'I could not read that file.' }; }
}

module.exports = { readText, zipEntry, docxText, pdfText };
