/**
 * Which folders go on the Files home screen, and where hidden ones sit.
 * A name starting with a dot is a hidden folder (or file): it is always listed, but after the normal ones and never among the top few.
 */
export type TopItem = { path: string; name: string; dir?: boolean; count?: number };
export const isDotName = (name: string): boolean => name.startsWith(".");
const KNOWN = ["download", "dcim", "documents", "pictures", "music", "movies", "whatsapp"];
const SKIP = new Set(["android"]);

/** Pinned folders first, then the usual ones (Download, DCIM, Documents, Pictures …), then the fullest. Never a hidden one. */
export function topFolders(items: TopItem[], pinned: { path: string; label: string }[], n = 4): { path: string; label: string; count?: number }[] {
  const out: { path: string; label: string; count?: number }[] = [];
  const seen = new Set<string>();
  const add = (path: string, label: string, count?: number) => {
    if (out.length >= n || seen.has(path) || isDotName(label) || isDotName(path.split("/").pop() ?? "")) return;
    seen.add(path);
    out.push({ path, label, count });
  };
  const dirs = items.filter((i) => i.dir && !isDotName(i.name) && !SKIP.has(i.name.toLowerCase()));
  for (const f of pinned) add(f.path, f.label, dirs.find((d) => d.path === f.path)?.count);
  const rank = (name: string) => { const k = KNOWN.indexOf(name.toLowerCase()); return k < 0 ? 99 : k; };
  const rest = [...dirs].sort((a, b) => rank(a.name) - rank(b.name) || (b.count ?? 0) - (a.count ?? 0) || a.name.localeCompare(b.name));
  for (const d of rest) add(d.path, d.name, d.count);
  return out;
}

/** Keeps the order given, but moves dot names to the end (also in the same order). */
export function hiddenLast<T extends { name: string }>(items: T[]): T[] {
  const normal: T[] = [];
  const dots: T[] = [];
  for (const i of items) (isDotName(i.name) ? dots : normal).push(i);
  return dots.length ? [...normal, ...dots] : items;
}
