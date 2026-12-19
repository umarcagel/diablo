/**
 * What Diablo's brain must never keep or share: cards, PINs, passwords, codes, keys, account numbers,
 * contact details, and anything that is about the person or goes stale. Pure logic, unit tested.
 */
import { hasCryptoSecret } from "../secrets";

const luhn = (digits: string): boolean => {
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (dbl) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
};

const hasCard = (text: string): boolean => {
  for (const m of text.matchAll(/(?:\d[ -]?){13,19}/g)) {
    const d = m[0].replace(/\D/g, "");
    if (d.length >= 13 && d.length <= 19 && luhn(d)) return true;
  }
  return false;
};

const SECRET_WORD = /\b(?:pin|passcode|password|passwd|pwd|cvv|cvc|otp|one[- ]time (?:code|password)|verification code|security code|login code|2fa|token|api[- ]?key|secret|bvn|nin|ssn|iban|account number|routing number|card number|sort code)\b/i;
const KEY_SHAPES = [
  /\b(?:sk|pk|rk|gsk|ghp|gho|xox[abp])[-_][A-Za-z0-9_-]{16,}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /\bAKIA[0-9A-Z]{12,}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/,
  /\b[A-Fa-f0-9]{32,}\b/,
  /\b[A-Za-z0-9+/]{40,}={0,2}\b/,
];
const CONTACT = [/[\w.+-]+@[\w-]+\.[\w.-]+/, /(?:\+|\b00)\d[\d ()-]{8,}\d/, /\b0\d{9,10}\b/, /\b\d{9,}\b/];
const URL_WITH_SECRET = /https?:\/\/\S*[?&](?:token|key|secret|auth|sig|password)=\S+/i;

/** True when the text holds something private that must never be stored or shared. */
export function isPrivate(text: string): boolean {
  const t = String(text ?? "");
  if (!t) return false;
  if (hasCard(t) || hasCryptoSecret(t) || URL_WITH_SECRET.test(t)) return true;
  if (KEY_SHAPES.some((r) => r.test(t))) return true;
  if (CONTACT.some((r) => r.test(t))) return true;
  // "my pin is 4821", "password: hunter2": a secret word followed by a value.
  if (SECRET_WORD.test(t) && /(?:\b(?:is|are|was|=|:)\s*|\s)[^\s]*\d[^\s]*/i.test(t) && /\b(?:is|are|was|=|:)/i.test(t)) return true;
  return false;
}

const PERSONAL = /\b(?:i|i'm|i've|i'll|i'd|me|my|mine|myself|we|our|ours|us)\b/i;
const STALE = /\b(?:today|tonight|tomorrow|yesterday|now|right now|currently|current|latest|newest|recent|recently|breaking|news|forecast|price|prices|cost of|score|scores|stock|stocks|exchange rate|rate of|who is the (?:president|prime minister|ceo|governor|leader)|this (?:week|month|year|morning|evening)|next (?:week|month|year)|last (?:week|month|year)|20[2-9]\d)\b/i;

/** True when a question and answer are general knowledge worth keeping: not private, not about the person, not time-sensitive. */
export function isGeneral(question: string, answer = ""): boolean {
  const q = String(question ?? "");
  if (isPrivate(q) || isPrivate(answer)) return false;
  // "How do I ..." / "what should I ..." are general how-to phrasings, not about the person.
  const asked = q.replace(/\b(?:how|what|where|when|why)\s+(?:do|can|should|could|would|will)\s+(?:i|we)\b/gi, "how to").replace(/\bhow\s+(?:i|we)\s+(?:can|could|should)\b/gi, "how to");
  if (PERSONAL.test(asked) || STALE.test(asked)) return false;
  if (/\b(?:alarm|reminder|remind me|note|task|notes|tasks|file|files|folder|photo|photos|contact|contacts|message|messages|sms|call|battery|storage)\b.*\b(?:set|add|delete|remove|open|send|read|show|find|move|copy|rename|create|cancel)\b/i.test(q)) return false;
  return true;
}
