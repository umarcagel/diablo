/** Pictures-to-PDF list handling: pure, no phone access. */
export const MAX_PICTURES = 2_000;

export type Picture = { uri: string; name: string };

/** Adds new pictures to the end, skipping repeats, up to the limit. Returns the list and how many were left out. */
export function addPictures(list: Picture[], fresh: Picture[]): { list: Picture[]; left: number } {
  const seen = new Set(list.map((p) => p.uri));
  const out = [...list];
  let left = 0;
  for (const p of fresh) {
    if (seen.has(p.uri)) continue;
    if (out.length >= MAX_PICTURES) {
      left++;
      continue;
    }
    seen.add(p.uri);
    out.push(p);
  }
  return { list: out, left };
}

export function movePicture(list: Picture[], from: number, to: number): Picture[] {
  if (from < 0 || from >= list.length) return list;
  const t = Math.max(0, Math.min(list.length - 1, to));
  if (t === from) return list;
  const out = [...list];
  const [item] = out.splice(from, 1);
  out.splice(t, 0, item);
  return out;
}

export function removePicture(list: Picture[], index: number): Picture[] {
  return list.filter((_, i) => i !== index);
}

/** A safe file name (without .pdf). */
export function pdfName(input: string, now = new Date()): string {
  const cleaned = input.replace(/\.pdf$/i, "").replace(/[\\/:*?"<>|\n\r]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  if (cleaned) return cleaned;
  const p = (n: number) => String(n).padStart(2, "0");
  return `Pictures ${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}${p(now.getMinutes())}`;
}

export function progressText(done: number, total: number): string {
  return total > 0 ? `Making your PDF… ${Math.min(done, total)} of ${total}` : "Making your PDF…";
}

export function resultText(r: { pages: number; skipped: number; path: string }): string {
  const skipped = r.skipped ? ` ${r.skipped} picture${r.skipped === 1 ? "" : "s"} couldn't be read and ${r.skipped === 1 ? "was" : "were"} left out.` : "";
  return `Your PDF is ready: ${r.pages} page${r.pages === 1 ? "" : "s"}, saved in ${r.path}.${skipped}`;
}

/** "make a PDF from pictures" style requests with no named pictures: open the picker screen directly. */
export function wantsPdfMaker(text: string): boolean {
  const t = text.toLowerCase().replace(/[.!?,]/g, " ").replace(/\s+/g, " ").trim();
  if (t.length > 120) return false;
  if (!/\bpdf\b/.test(t)) return false;
  if (!/\b(pictures?|photos?|images?|screenshots?|pics?)\b/.test(t)) return false;
  if (!/\b(make|create|convert|turn|combine|merge|put|join|build)\b/.test(t)) return false;
  // asking for specific, already-named pictures is left to the assistant
  if (/\b(last|latest|newest|recent)\b|\bnamed\b|\bcalled\b|\.(jpg|jpeg|png)\b/.test(t)) return false;
  return true;
}
