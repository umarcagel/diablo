/** Pure helpers for phone actions (no React Native), so they can be unit tested. */
/** Rank so the closest name wins: exact, then whole-word start, then contains; mobile numbers first. */
export function pickContact(list: Array<{ name: string; number: string; type: number }>, query: string) {
  const q = query.trim().toLowerCase();
  const score = (c: { name: string; type: number }) => {
    const n = c.name.toLowerCase();
    const base = n === q ? 0 : n.startsWith(q) ? 1 : n.split(/\s+/).some((w) => w === q) ? 2 : 3;
    return base * 10 + (c.type === 2 ? 0 : 5);
  };
  return [...list].sort((a, b) => score(a) - score(b))[0] ?? null;
}
