/** Ask questions about one document. The document is cut into pages; only the pages that fit the question are sent. */

export type DocPage = { n: number; text: string };

const PART = 3000;

/** PDF text has form-feeds between pages. Anything else is cut into parts at paragraph breaks. */
export function splitPages(text: string): { pages: DocPage[]; label: "Page" | "Part" } {
  if (text.includes("\f")) {
    const raw = text.split("\f");
    const pages = raw.map((t, i) => ({ n: i + 1, text: t.trim() })).filter((p) => p.text);
    return { pages, label: "Page" };
  }
  const pages: DocPage[] = [];
  let cur = "";
  for (const para of text.split(/\n{1,}/)) {
    if (cur && cur.length + para.length > PART) {
      pages.push({ n: pages.length + 1, text: cur.trim() });
      cur = "";
    }
    cur += `${para}\n`;
    while (cur.length > PART * 2) {
      pages.push({ n: pages.length + 1, text: cur.slice(0, PART).trim() });
      cur = cur.slice(PART);
    }
  }
  if (cur.trim()) pages.push({ n: pages.length + 1, text: cur.trim() });
  return { pages, label: "Part" };
}

const STOP = new Set("the a an and or of to in on for with is are was were be this that it as at by from what which who how when where why does do did can could would should about tell me my please".split(" "));

export function terms(question: string): string[] {
  return [...new Set(question.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w)))];
}

/** How well a page fits the question: each term counts once per page plus a little for repeats. */
export function pageScore(page: string, ts: string[]): number {
  const low = page.toLowerCase();
  let s = 0;
  for (const t of ts) {
    const at = low.indexOf(t);
    if (at < 0) continue;
    s += 2;
    let rest = low.indexOf(t, at + t.length);
    let extra = 0;
    while (rest >= 0 && extra < 3) {
      extra++;
      rest = low.indexOf(t, rest + t.length);
    }
    s += extra * 0.5;
  }
  return s;
}

/**
 * The text to send with one question: the whole document when it fits the budget, otherwise the first page
 * plus the best-matching pages, in reading order, each tagged so the answer can say where it came from.
 */
export function pagesForQuestion(pages: DocPage[], label: "Page" | "Part", question: string, budget = 14_000): { text: string; used: number[]; total: number } {
  const total = pages.length;
  const fmt = (p: DocPage) => `[${label} ${p.n}]\n${p.text}`;
  const all = pages.map(fmt).join("\n\n");
  if (all.length <= budget) return { text: all, used: pages.map((p) => p.n), total };
  const ts = terms(question);
  const ranked = [...pages].map((p) => ({ p, s: pageScore(p.text, ts) })).sort((a, b) => b.s - a.s || a.p.n - b.p.n);
  const chosen = new Set<number>();
  let size = 0;
  const take = (p: DocPage) => {
    const add = fmt(p).length + 2;
    if (chosen.has(p.n) || size + add > budget) return;
    chosen.add(p.n);
    size += add;
  };
  if (pages[0]) take(pages[0]);
  for (const r of ranked) if (r.s > 0) take(r.p);
  // Nothing matched: send the opening pages so the AI still has something to go on.
  if (chosen.size <= 1) for (const p of pages) take(p);
  const used = pages.filter((p) => chosen.has(p.n));
  return { text: used.map(fmt).join("\n\n"), used: used.map((p) => p.n), total };
}

export function docChatNote(name: string, label: string, used: number[], total: number): string {
  return `You are answering questions about the document "${name}". Only some ${label.toLowerCase()}s may be included (${used.length} of ${total}). Answer from the text provided, and say which ${label.toLowerCase()} each fact is on, like (${label.toLowerCase()} 3). If the answer is not in the text provided, say so and say that it may be on another ${label.toLowerCase()}.`;
}
