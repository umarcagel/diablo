/**
 * Google bridge. Diablo talks to the user's own Google account through a small Google Apps Script the user
 * pastes into script.google.com once. The script runs as the user, so it can read and change their Drive,
 * Docs and Sheets, and no Google Cloud project or app review is needed.
 * Pure helpers only (request building, response parsing, the script text); the network part is in lib/google.ts.
 */

export type GoogleResponse = { ok: true; data: Record<string, unknown> } | { ok: false; error: string };

export function newToken(randomBytes: (n: number) => number[] = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 256))): string {
  return randomBytes(24).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function isScriptUrl(url: string): boolean {
  return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec\/?$/.test(url.trim());
}

export function buildRequest(action: string, params: Record<string, unknown>, token: string): string {
  return JSON.stringify({ token, action, params });
}

export function parseResponse(text: string): GoogleResponse {
  const t = text.trim();
  if (!t) return { ok: false, error: "Google sent back nothing. Check that the script is deployed for “Anyone”." };
  if (t.startsWith("<")) return { ok: false, error: "Google asked for a sign-in instead of running the script. In Apps Script choose Deploy → Manage deployments and set “Who has access” to Anyone." };
  try {
    const o = JSON.parse(t) as Record<string, unknown>;
    if (typeof o.error === "string") return { ok: false, error: o.error };
    return { ok: true, data: o };
  } catch {
    return { ok: false, error: "Google sent back something unexpected." };
  }
}

/** Parse a "rows" argument: a JSON array of arrays, or of plain values for one row each. Cells become text or numbers. */
export function parseRows(raw: string): { ok: true; rows: (string | number)[][] } | { ok: false; error: string } {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The rows must be a JSON list, for example [[\"Item\",\"Price\"],[\"Rice\",1200]]." };
  }
  if (!Array.isArray(v) || v.length === 0) return { ok: false, error: "The rows list is empty." };
  if (v.length > 2000) return { ok: false, error: "Too many rows at once (limit 2000)." };
  const rows: (string | number)[][] = [];
  for (const r of v) {
    const arr = Array.isArray(r) ? r : [r];
    if (arr.length > 60) return { ok: false, error: "Too many columns (limit 60)." };
    rows.push(arr.map((c) => (typeof c === "number" && Number.isFinite(c) ? c : String(c ?? ""))));
  }
  return { ok: true, rows };
}

export function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** The Apps Script the user pastes. __TOKEN__ is replaced with the secret that only this phone and the script know. */
export const SCRIPT_TEMPLATE = `// Diablo AI bridge. Runs as you. Keep the web address and the secret private.
const TOKEN = "__TOKEN__";

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    if (req.token !== TOKEN) return out({ error: "Wrong secret." });
    const p = req.params || {};
    switch (req.action) {
      case "ping": return out({ ok: true, email: Session.getEffectiveUser().getEmail() });
      case "drive.search": return out(driveSearch(p));
      case "drive.read": return out(driveRead(p));
      case "drive.upload": return out(driveUpload(p));
      case "drive.trash": DriveApp.getFileById(p.id).setTrashed(true); return out({ ok: true });
      case "docs.create": return out(docsCreate(p));
      case "docs.append": DocumentApp.openById(p.id).getBody().appendParagraph(String(p.text)); return out({ ok: true });
      case "docs.replace": return out(docsReplace(p));
      case "sheets.create": return out(sheetsCreate(p));
      case "sheets.write": return out(sheetsWrite(p));
      case "sheets.append": return out(sheetsAppend(p));
      default: return out({ error: "Unknown action." });
    }
  } catch (err) {
    return out({ error: String(err && err.message ? err.message : err) });
  }
}

function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function esc(s) { return String(s).replace(/\\\\/g, "\\\\\\\\").replace(/'/g, "\\\\'"); }
function info(f) { return { id: f.getId(), name: f.getName(), type: f.getMimeType(), url: f.getUrl(), modified: f.getLastUpdated().toISOString(), size: f.getSize() }; }

function driveSearch(p) {
  const q = p.query ? "title contains '" + esc(p.query) + "' and trashed = false" : "trashed = false";
  const it = DriveApp.searchFiles(q);
  const items = [];
  while (it.hasNext() && items.length < 200) items.push(info(it.next()));
  items.sort(function (a, b) { return b.modified.localeCompare(a.modified); });
  return { items: items.slice(0, p.limit || 20) };
}

function driveRead(p) {
  const f = DriveApp.getFileById(p.id);
  const type = f.getMimeType();
  if (type === MimeType.GOOGLE_DOCS) return { name: f.getName(), type: "doc", text: DocumentApp.openById(p.id).getBody().getText().slice(0, 60000) };
  if (type === MimeType.GOOGLE_SHEETS) {
    const sh = SpreadsheetApp.openById(p.id).getSheets()[0];
    const vals = sh.getDataRange().getDisplayValues().slice(0, 300);
    return { name: f.getName(), type: "sheet", sheet: sh.getName(), rows: vals };
  }
  if (type.indexOf("text/") === 0 || type === "application/json") return { name: f.getName(), type: "text", text: f.getBlob().getDataAsString().slice(0, 60000) };
  return { error: "That kind of file cannot be read as text." };
}

function folderNamed(name) {
  const it = DriveApp.getFoldersByName(name);
  return it.hasNext() ? it.next() : DriveApp.createFolder(name);
}

function driveUpload(p) {
  const folder = folderNamed(p.folder || "Diablo backups");
  if (p.replace) {
    const old = folder.getFilesByName(p.name);
    while (old.hasNext()) old.next().setTrashed(true);
  }
  const blob = Utilities.newBlob(Utilities.base64Decode(p.base64), p.mime || "application/octet-stream", p.name);
  return info(folder.createFile(blob));
}

function docsCreate(p) {
  const d = DocumentApp.create(p.title || "Diablo document");
  if (p.text) d.getBody().setText(String(p.text));
  return { id: d.getId(), url: d.getUrl() };
}

function docsReplace(p) {
  const body = DocumentApp.openById(p.id).getBody();
  const found = body.findText(esc2(p.find));
  body.replaceText(esc2(p.find), String(p.replace));
  return { ok: true, replaced: !!found };
}
function esc2(s) { return String(s).replace(/[.*+?^$()|[\\]{}\\\\]/g, "\\\\$&"); }

function sheetsCreate(p) {
  const s = SpreadsheetApp.create(p.title || "Diablo sheet");
  if (p.rows && p.rows.length) s.getSheets()[0].getRange(1, 1, p.rows.length, width(p.rows)).setValues(pad(p.rows));
  return { id: s.getId(), url: s.getUrl() };
}
function width(rows) { return rows.reduce(function (m, r) { return Math.max(m, r.length); }, 1); }
function pad(rows) { const w = width(rows); return rows.map(function (r) { const c = r.slice(); while (c.length < w) c.push(""); return c; }); }

function sheetsWrite(p) {
  const ss = SpreadsheetApp.openById(p.id);
  const sh = p.sheet ? ss.getSheetByName(p.sheet) : ss.getSheets()[0];
  const start = sh.getRange(p.start || "A1");
  sh.getRange(start.getRow(), start.getColumn(), p.rows.length, width(p.rows)).setValues(pad(p.rows));
  return { ok: true };
}

function sheetsAppend(p) {
  const ss = SpreadsheetApp.openById(p.id);
  const sh = p.sheet ? ss.getSheetByName(p.sheet) : ss.getSheets()[0];
  const row = sh.getLastRow() + 1;
  sh.getRange(row, 1, p.rows.length, width(p.rows)).setValues(pad(p.rows));
  return { ok: true, firstRow: row };
}
`;

export function buildScript(token: string): string {
  return SCRIPT_TEMPLATE.replace("__TOKEN__", token);
}
