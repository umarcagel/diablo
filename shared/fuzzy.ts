/**
 * Typos: "batery", "flashligt", "donwloads". A word Diablo does not know, that is one slip away from exactly one word it does
 * know, is read as that word. Pure code, unit tested.
 */
/** Edit distance where swapping two neighbouring letters counts as one slip. */
export function editDistance(a: string, b: string): number {
  const n = a.length, m = b.length;
  if (Math.abs(n - m) > 3) return 9;
  const d: number[][] = Array.from({ length: n + 1 }, (_, i) => [i, ...Array<number>(m).fill(0)]);
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[n][m];
}

/** The one known word this word is a slip of, or null (unknown, too short, or two equally close words). */
export function nearestWord(word: string, vocab: ReadonlySet<string>): string | null {
  if (word.length < 4 || vocab.has(word) || /\d/.test(word)) return null;
  const limit = word.length >= 8 ? 2 : 1;
  let best: string | null = null, bestD = 99, tie = false;
  for (const v of vocab) {
    if (Math.abs(v.length - word.length) > limit || v.length < 4) continue;
    const dist = editDistance(word, v);
    if (dist > limit) continue;
    if (dist < bestD) { best = v; bestD = dist; tie = false; } else if (dist === bestD && best && v.replace(/s$/, "") !== best.replace(/s$/, "")) tie = true;
  }
  return best && !tie ? best : null;
}

/** The sentence with slipped words put right. Words it knows, numbers and short words are left alone. */
export function fixTypos(input: string, vocab: ReadonlySet<string>): string {
  return String(input ?? "").replace(/[A-Za-z]+/g, (w) => {
    const lower = w.toLowerCase();
    return nearestWord(lower, vocab) ?? w;
  });
}

const ONES: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
/** "fifty percent" becomes "50 percent"; "twenty five" becomes "25"; "a hundred" becomes "100". Other words are untouched. */
export function numberWords(input: string): string {
  const words = String(input ?? "").split(/(\s+)/);
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i].toLowerCase().replace(/[^a-z-]/g, "");
    const tail = words[i].replace(/^[A-Za-z-]+/, "");
    if (w === "hundred" || (w === "one" && words[i + 2]?.toLowerCase().replace(/[^a-z]/g, "") === "hundred")) {
      out.push("100"); if (w === "one") i += 2; continue;
    }
    if (w in TENS) {
      const nxt = words[i + 2]?.toLowerCase().replace(/[^a-z]/g, "") ?? "";
      if (nxt && nxt in ONES && ONES[nxt] >= 1 && ONES[nxt] <= 9) { out.push(String(TENS[w] + ONES[nxt]) + words[i + 2].replace(/^[A-Za-z]+/, "")); i += 2; continue; }
      out.push(String(TENS[w]) + tail); continue;
    }
    if (w in ONES && w !== "one") { out.push(String(ONES[w]) + tail); continue; }
    out.push(words[i]);
  }
  return out.join("");
}
