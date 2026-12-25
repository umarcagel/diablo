/**
 * When the AI answers "I can't" about something Diablo can do, this finds the matching feature in the features list and
 * turns the refusal into a pointer to it. Pure: matching is by plain words, never by asking an AI.
 */
export type Feat = { id: string; title: string; says: string; try?: string[] };

const REFUSAL = /\b(?:i\s+(?:can(?:'|’)?t|cannot|can not|am not able|am unable|'m not able|'m unable|do not have|don(?:'|’)t have|have no|lack)|i(?:'|’)m (?:not able|unable|sorry,? but i)|no (?:tool|ability|way|capability)|not able to|unable to|not supported|no real)\b/i;
export const isRefusal = (reply: string): boolean => reply.length > 0 && reply.length < 700 && REFUSAL.test(reply);

const STOP = new Set("about after also and any are can could did does for from have how into just like make may might more need not one our out please should some tell that the their them then there these they this want what when where which while will with would you your yourself diablo something anything everything able".split(" "));
const stem = (w: string): string => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
export const tokens = (s: string): string[] => [...new Set(String(s ?? "").toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).map((w) => w.replace(/'/g, "")).filter((w) => w.length >= 4 && !STOP.has(w)).map(stem))];

/** The feature a request is about, or null when nothing fits clearly. */
export function featureFor(request: string, list: readonly Feat[]): Feat | null {
  const want = tokens(request);
  if (!want.length) return null;
  const bag = list.map((f) => ({ f, head: new Set(tokens(`${f.title} ${(f.try ?? []).join(" ")}`)), body: new Set(tokens(f.says)) }));
  const df = new Map<string, number>();
  for (const b of bag) for (const w of new Set([...b.head, ...b.body])) df.set(w, (df.get(w) ?? 0) + 1);
  const scored = bag.map((b) => {
    let s = 0;
    for (const w of want) {
      if (!b.head.has(w) && !b.body.has(w)) continue;
      const n = df.get(w) ?? 1;
      s += (b.head.has(w) ? 2 : 1) + (n === 1 ? 2 : n === 2 ? 1 : 0);
    }
    return { f: b.f, s };
  }).sort((a, b) => b.s - a.s);
  const [best, next] = scored;
  return best && best.s >= 3 && best.s > (next?.s ?? 0) ? best.f : null;
}

const first = (s: string): string => { const x = (s.split(/(?<=[.!?])\s/)[0] ?? s).replace(/[.]$/, ""); return x.length > 220 ? x.slice(0, 220).replace(/\s+\S*$/, "") + "..." : x; };

/** The replacement text for a refused request, or null when the answer was not a refusal or no feature fits. */
export function refusalFix(request: string, reply: string, list: readonly Feat[]): { text: string; feature: Feat } | null {
  if (!isRefusal(reply)) return null;
  const f = featureFor(request, list);
  if (!f) return null;
  const tryIt = f.try?.[0] ? ` Try saying: “${f.try[0]}”.` : "";
  return { text: `I can help with that. ${f.title}: ${first(f.says)}.${tryIt}`, feature: f };
}
