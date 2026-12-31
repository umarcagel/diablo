/**
 * Hidden music folders. A rule is either "~word" (hides every folder whose path contains the word, any case: "~whatsapp" hides
 * all WhatsApp audio wherever it is) or a folder path (hides that folder and everything inside). Hidden songs are never deleted,
 * only left out of the music list. Pure code, unit tested.
 */
export const WHATSAPP = "~whatsapp";
export const DEFAULT_RULES: readonly string[] = [WHATSAPP];

export function parseRules(raw: unknown): string[] {
  if (raw === null || raw === undefined) return [...DEFAULT_RULES]; // never set: WhatsApp starts hidden
  return Array.isArray(raw) ? [...new Set(raw.filter((r): r is string => typeof r === "string").map((r) => r.trim().replace(/\/+$/, "")).filter(Boolean))] : [...DEFAULT_RULES];
}

const low = (s: string) => s.toLowerCase();
/** The rule that hides this folder, or null when it is shown. */
export function hiddenBy(dir: string, rules: readonly string[]): string | null {
  const d = dir.replace(/^\/+|\/+$/g, "");
  for (const r of rules) {
    if (r.startsWith("~")) { if (low(d).includes(low(r.slice(1)))) return r; }
    else if (d === r || d.startsWith(`${r}/`)) return r;
  }
  return null;
}

export const isHidden = (dir: string, rules: readonly string[]): boolean => hiddenBy(dir, rules) !== null;
export const whatsappHidden = (rules: readonly string[]): boolean => rules.includes(WHATSAPP);
export const toggleWhatsApp = (rules: readonly string[]): string[] => (whatsappHidden(rules) ? rules.filter((r) => r !== WHATSAPP) : [...rules, WHATSAPP]);
/** Hide or show one folder (and what is inside it). */
export function setDirHidden(rules: readonly string[], dir: string, hide: boolean): string[] {
  const d = dir.replace(/^\/+|\/+$/g, "");
  const rest = rules.filter((r) => r.startsWith("~") || !(r === d || d.startsWith(`${r}/`) || r.startsWith(`${d}/`)));
  return hide ? [...rest, d] : rest;
}
export const excludeJson = (rules: readonly string[]): string => JSON.stringify(rules);

export type FolderRow = { dir: string; count: number; hidden: boolean };
/** The folders to list on the Folders page: every folder with songs, except those under the WhatsApp rule (they are one row), biggest first. */
export function folderRows(folders: { dir: string; count: number }[], rules: readonly string[]): { rows: FolderRow[]; whatsapp: { count: number; folders: number } } {
  const wa = { count: 0, folders: 0 };
  const rows: FolderRow[] = [];
  for (const f of folders) {
    if (low(f.dir).includes("whatsapp")) { wa.count += f.count; wa.folders++; continue; }
    rows.push({ dir: f.dir, count: f.count, hidden: isHidden(f.dir, rules) });
  }
  return { rows: rows.sort((a, b) => b.count - a.count || a.dir.localeCompare(b.dir)), whatsapp: wa };
}
