/** Files named in a reply (by their full path on the phone) become tappable cards under it. */
export type PathCard = { path: string; name: string; folder: string };

const PATH = /(?:\/storage\/(?:emulated\/\d+|[A-Za-z0-9-]+)|\/sdcard)\/[^\n"'<>|*?`]+/g;

export function pathsIn(text: string, max = 6): PathCard[] {
  const out: PathCard[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(PATH)) {
    // Stop at the end of the file name: trailing punctuation, brackets or an explanatory dash are not part of it.
    let p = m[0].replace(/\s+[-–—(\[].*$/, "").replace(/[\s.,;:!)\]*]+$/, "");
    if (/\/$/.test(p)) continue;
    const name = p.split("/").pop() ?? "";
    // A real file has an extension; a bare folder path is not a card.
    if (!/\.[A-Za-z0-9]{1,6}$/.test(name)) continue;
    if (seen.has(p)) continue;
    seen.add(p);
    out.push({ path: p, name, folder: p.slice(0, p.length - name.length).replace(/\/$/, "").split("/").slice(-2).join("/") });
    if (out.length >= max) break;
  }
  return out;
}
