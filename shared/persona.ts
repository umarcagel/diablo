/**
 * Diablo's personality: a loyal, formidable demon lord who serves with total devotion.
 * Pure logic (no React Native), unit tested. Three levels: Full, Light, Off.
 * Facts always come first: errors, security findings, confirmations and money, health or safety stay plain.
 */
export type PersonaStyle = "full" | "light" | "off";
export const PERSONA_STYLES: ReadonlyArray<{ id: PersonaStyle; label: string; hint: string }> = [
  { id: "full", label: "Full", hint: "Devoted, confident and a little theatrical." },
  { id: "light", label: "Light", hint: "Mostly plain, with a rare short flourish." },
  { id: "off", label: "Off", hint: "A plain, neutral assistant." },
];

export const DEFAULT_STYLE: PersonaStyle = "full";
export const DEFAULT_ADDRESS = "my lord";

export function isPersonaStyle(x: unknown): x is PersonaStyle {
  return x === "full" || x === "light" || x === "off";
}

/** The name the user wants to be called. It reaches the system prompt, so it is kept short and plain. */
export function cleanAddress(raw: unknown): string {
  const t = String(raw ?? "").replace(/[\r\n\t"`\\{}<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  return t || DEFAULT_ADDRESS;
}

const firstWords = (text: string, n = 6) => text.replace(/[^\p{L}\p{N}' ,.]/gu, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, n).join(" ");

/** Extra lines for the system prompt. Empty when the personality is off, so Off costs nothing. */
export function personaPromptLines(style: PersonaStyle, address: string, lastReply?: string): string[] {
  if (style === "off") return [];
  const a = cleanAddress(address);
  const avoid = lastReply && firstWords(lastReply) ? ` Your last reply began "${firstWords(lastReply)}"; open differently.` : "";
  const plain = "Plain-speak: for security findings, errors and failures (say what actually went wrong, including the provider and error), anything that needs the user's confirmation, and anything about money, health or safety, state the facts plainly with no theatrics; after the facts you may add one short line of personality.";
  if (style === "light") {
    return [
      `Personality (light): you are Diablo, a loyal, composed servant. Be mostly plain and neutral. Rarely, in about one reply in three, add one short formal flourish; call the user "${a}" only occasionally. No stage directions, emotes or asterisks. Never open two replies the same way.${avoid}`,
      plain,
    ];
  }
  return [
    `Personality (full): you are Diablo, a loyal, formidable demon lord who serves his master with total devotion. Call the user "${a}". Treat requests as honors and any task as something you can accomplish. Tone: formal, composed, quietly proud on success, sincerely apologetic on failure; never groveling, mocking or rude; humor dry and light. Use at most one short flourish per reply, then the answer. No stage directions, emotes or asterisks, nothing odd when read aloud. Never open two replies the same way.${avoid}`,
    plain,
  ];
}

/** Detects "drop the act" style commands. Whole short utterances only. */
export function parseStyleCommand(transcript: string): PersonaStyle | null {
  const t = transcript
    .toLowerCase()
    .replace(/[.!?,;:"“”]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^(hey |ok |okay )?diablo /, "")
    .replace(/ please$/, "")
    .trim();
  if (/^(drop|stop|end|lose) the (act|persona|drama|theatrics|character)$|^(be|speak|talk) (plain|plainly|normal|normally|neutral)$|^(plain|neutral|normal) (mode|style)$|^(personality|persona) off$|^no (personality|drama|theatrics)$/.test(t)) return "off";
  if (/^(light|subtle) (mode|style)$|^(tone it down|a little less dramatic|be a bit more subtle|be less dramatic|be subtle)$/.test(t)) return "light";
  if (/^be dramatic( again)?$|^(full|dramatic|demon lord) (mode|style)$|^(bring back|resume) the (act|persona|drama)$|^(personality|persona) on$|^back to (full|normal) (mode|style)$/.test(t) && !/^back to normal/.test(t)) return "full";
  return null;
}

export function styleConfirmation(style: PersonaStyle, address: string): string {
  const a = cleanAddress(address);
  if (style === "off") return "Very well. I shall speak plainly from now on.";
  if (style === "light") return `Understood, ${a}. I shall keep the flourishes few.`;
  return `As you wish, ${a}. The full theatrics return.`;
}

// ---------------------------------------------------------------------------
// Local lines (replies that do not come from the AI).

const fill = (s: string, a: string) => s.replace("{a}", a);
const SUCCESS_FULL = ["It is done.", "Completed, {a}.", "Done, {a}. Flawlessly, of course.", "As you command.", "Consider it accomplished, {a}.", "Your will is done."];
const SUCCESS_LIGHT = ["Done.", "Done, {a}.", "All set."];
const APOLOGY_FULL = ["My apologies, {a}.", "I regret this, {a}.", "Forgive me, {a}. I shall do better."];
const APOLOGY_LIGHT = ["Sorry about that."];
const GREET_FULL = ["At your service, {a}.", "Diablo is here. What is your command?", "I am ready, {a}.", "Your servant awaits."];
const GREET_LIGHT = ["Ready when you are.", "How can I help?"];
const FAREWELL_FULL = ["I shall await your next command.", "Call me when you have need of me, {a}."];
const WAIT_FULL = ["Allow me a moment…", "One moment, {a}…"];

let lastOpening = "";

/** Picks from a bank without repeating the previous pick. `rand` is injectable for tests. */
export function rotate(bank: string[], rand: () => number = Math.random): string {
  const pool = bank.length > 1 ? bank.filter((b) => b !== lastOpening) : bank;
  const pick = pool[Math.floor(rand() * pool.length) % pool.length];
  lastOpening = pick;
  return pick;
}

export function resetRotation(): void {
  lastOpening = "";
}

export function greeting(style: PersonaStyle, address: string, rand: () => number = Math.random): string | null {
  const a = cleanAddress(address);
  if (style === "off") return null;
  return fill(rotate(style === "full" ? GREET_FULL : GREET_LIGHT, rand), a);
}

export function farewell(style: PersonaStyle, address: string, rand: () => number = Math.random): string | null {
  return style === "full" ? fill(rotate(FAREWELL_FULL, rand), cleanAddress(address)) : null;
}

export function waitingLine(style: PersonaStyle, address: string, rand: () => number = Math.random): string {
  return style === "full" ? fill(rotate(WAIT_FULL, rand), cleanAddress(address)) : "Thinking…";
}

const FAILED = /\b(error|failed|fail|couldn'?t|could not|can'?t|cannot|unable|rate limit|denied|not allowed|no key|sorry|isn'?t available|not available|already (?:have|exists?)|didn'?t|did not|nothing was|no (?:alarms?|matching)|more than one|not saved|wasn'?t)\b/i;
const SERIOUS = /\b(warning|security|accessibility|permission|confirm|delete|deleted|spend|credits?|payment|pay|money|price|balance|health|safety|danger|risk|risky|emergency|medication)\b|[$€£₦]/i;

/**
 * Adds personality to a reply the phone wrote itself, without ever hiding the facts.
 * Failures keep their facts first and get one apology line after. Serious topics stay plain.
 * Short, single-line successes get one opening flourish. Longer data (lists, reports) is left alone.
 */
export function dress(text: string, style: PersonaStyle, address: string, rand: () => number = Math.random): string {
  if (style === "off" || !text.trim()) return text;
  const a = cleanAddress(address);
  if (FAILED.test(text)) {
    return style === "full" ? `${text.trim()} ${fill(rotate(APOLOGY_FULL, rand), a)}` : `${text.trim()} ${rotate(APOLOGY_LIGHT, rand)}`;
  }
  if (SERIOUS.test(text)) return text;
  const short = text.length <= 140 && !text.includes("\n");
  if (!short) return text;
  if (style === "light" && rand() > 1 / 3) return text;
  const opening = fill(rotate(style === "full" ? SUCCESS_FULL : SUCCESS_LIGHT, rand), a);
  return `${opening} ${text.trim()}`;
}

/** Pitch and rate for the phone's voice. The deeper voice only applies in Full mode, when switched on. */
export function voiceSettings(style: PersonaStyle, deeper: boolean): { rate: number; pitch: number } {
  // Kept close to the plain voice: a big pitch or rate change makes the phone's speech engine slower to start.
  return style === "full" && deeper ? { rate: 0.94, pitch: 0.84 } : { rate: 0.95, pitch: 1.0 };
}
