/** Shows the flat list of names inside an archive as folders you can step into: pure logic, tested in Node. */
import { formatBytes } from "./phone-format";

export type ArchiveEntry = { name: string; size: number; dir: boolean };
export type ArchiveRow = { name: string; path: string; dir: boolean; size: number; count: number };

const clean = (s: string): string => s.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");

/** What is directly inside `prefix` ("" is the top): folders first, then files, each sorted by name. Folders that only exist as part of a file's path are included. */
export function childrenOf(entries: ArchiveEntry[], prefix: string): ArchiveRow[] {
  const base = clean(prefix);
  const head = base ? `${base}/` : "";
  const rows = new Map<string, ArchiveRow>();
  for (const e of entries) {
    const full = clean(e.name);
    if (!full.startsWith(head) || full === base) continue;
    const rest = full.slice(head.length);
    if (!rest) continue;
    const slash = rest.indexOf("/");
    const name = slash === -1 ? rest : rest.slice(0, slash);
    const path = head + name;
    const isDir = slash !== -1 || e.dir;
    const row = rows.get(path) ?? { name, path, dir: isDir, size: 0, count: 0 };
    if (isDir) row.dir = true;
    if (!e.dir) {
      row.size += e.size;
      row.count += 1;
    }
    rows.set(path, row);
  }
  return [...rows.values()].sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) : a.dir ? -1 : 1));
}

export const parentPrefix = (prefix: string): string => {
  const c = clean(prefix);
  const i = c.lastIndexOf("/");
  return i === -1 ? "" : c.slice(0, i);
};

export function rowHint(r: ArchiveRow): string {
  return r.dir ? `${r.count} file${r.count === 1 ? "" : "s"} · ${formatBytes(r.size)}` : formatBytes(r.size);
}

/** Total size and file count of everything under the chosen paths. */
export function selectionTotals(entries: ArchiveEntry[], chosen: string[]): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  for (const e of entries) {
    if (e.dir) continue;
    const n = clean(e.name);
    if (chosen.some((c) => n === c || n.startsWith(`${c}/`))) {
      files++;
      bytes += e.size;
    }
  }
  return { files, bytes };
}
