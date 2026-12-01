/** The optional AI digest: builds the question for the person's own AI provider and reads the answer back safely. */
export type DigestInput = { path: string; name: string; text: string };
export type DigestItem = { title: string; why: string; name: string };

export const DIGEST_MAX_ITEMS = 3;
export const DIGEST_MIN_HOURS = 20;

export function digestDue(lastRun: number, now: number): boolean {
  return now - lastRun >= DIGEST_MIN_HOURS * 3600000;
}

export function buildDigestPrompt(items: DigestInput[]): string {
  const list = items.slice(0, 12).map((x, i) => `[${i + 1}] ${x.name}: ${x.text.slice(0, 500)}`).join("\n");
  return [
    "You help a phone user notice things that need attention. Below are short snippets from their recent screenshots, documents and notes.",
    `Pick at most ${DIGEST_MAX_ITEMS} things that really need action soon: a deadline, a bill or payment, an appointment, a promise left unfinished. Ignore anything else. If nothing needs attention, answer [].`,
    'Answer with ONLY a JSON array like [{"title":"Short headline","why":"One short sentence why","name":"the file name"}]. Do not repeat passwords, PINs or card numbers.',
    "",
    list,
  ].join("\n");
}

export function parseDigest(text: string): DigestItem[] {
  const m = /\[[\s\S]*\]/.exec(text || "");
  if (!m) return [];
  try {
    const v = JSON.parse(m[0]) as unknown;
    if (!Array.isArray(v)) return [];
    const out: DigestItem[] = [];
    for (const o of v) {
      if (!o || typeof o !== "object") continue;
      const r = o as Record<string, unknown>;
      const title = typeof r.title === "string" ? r.title.trim().slice(0, 80) : "";
      if (title.length < 3) continue;
      out.push({ title, why: typeof r.why === "string" ? r.why.trim().slice(0, 160) : "", name: typeof r.name === "string" ? r.name.trim().slice(0, 80) : "" });
      if (out.length >= DIGEST_MAX_ITEMS) break;
    }
    return out;
  } catch {
    return [];
  }
}
