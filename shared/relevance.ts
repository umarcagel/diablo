/**
 * "Pick what is relevant": plain word matching, no AI and no model on the phone, nothing sent anywhere.
 * Used to choose which Diablo skills and which lessons go to the AI with a question. Pure, unit tested.
 */
const STOP = new Set(("a an and are as at be but by can could do does for from had has have how i if in into is it its just me my of on or our so than that the their them then there these they this to up us was we were what when where which who will with would you your please diablo hey hi okay ok now also want need like get make let know tell show").split(" "));

/** Lower-case words without little words, with simple endings removed (alarms = alarm, importing = import). */
export function tokens(text: string): string[] {
  const out: string[] = [];
  for (const raw of String(text ?? "").toLowerCase().split(/[^a-z0-9\u00C0-\u024F]+/)) {
    if (raw.length < 2 || STOP.has(raw)) continue;
    out.push(stem(raw));
  }
  return out;
}

export function stem(w: string): string {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && w.endsWith("es") && /(ch|sh|x|s|z)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

export type Weighted = { text: string; weight: number };

/** How well a question matches a thing described by weighted pieces of text. Each distinct matching word counts once per piece. */
export function score(question: ReadonlySet<string>, pieces: readonly Weighted[]): number {
  let s = 0;
  for (const p of pieces) {
    const seen = new Set<string>();
    for (const t of tokens(p.text)) if (question.has(t) && !seen.has(t)) { seen.add(t); s += p.weight; }
  }
  return s;
}

export const tokenSet = (text: string): Set<string> => new Set(tokens(text));
