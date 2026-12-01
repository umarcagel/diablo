import { hasCryptoSecret } from "./secrets";
/**
 * Screenshot scanning (on the phone, read-only). The text was already read by the phone's own text
 * recogniser. Screenshots that look like they hold secrets are skipped entirely.
 */
export function luhnOk(digits: string): boolean {
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

const SECRET_WORDS =
  /\b(password|passcode|passwd|pass phrase|cvv|cvc|security code|verification code|one[- ]time (?:code|password)|otp|pin code|\bpin\b|recovery (?:phrase|code)|seed phrase|private key|secret key|api key|access token|auth(?:entication)? code|login code|2fa|bvn|nin number|social security)\b/i;

/** True if the text looks like it holds passwords, card numbers, security codes or keys. */
export function isSensitive(text: string): boolean {
  if (hasCryptoSecret(text)) return true;
  if (SECRET_WORDS.test(text)) return true;
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)) return true;
  if (/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/.test(text)) return true; // IBAN
  if (/\b[A-Za-z0-9_-]{32,}\b/.test(text)) return true; // long key-like strings
  for (const m of text.matchAll(/\b(?:\d[ -]?){13,19}\b/g)) {
    const digits = m[0].replace(/[ -]/g, "");
    if (digits.length >= 13 && digits.length <= 19 && luhnOk(digits)) return true;
  }
  return false;
}

export type ShotItem = { path: string; modified: number; text: string };

export function shotTitle(modified: number): string {
  const d = new Date(modified);
  const p = (n: number) => String(n).padStart(2, "0");
  return `Screenshot ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function parseShots(raw: string): ShotItem[] {
  try {
    const o = JSON.parse(raw);
    if (!o || !Array.isArray(o.items)) return [];
    return o.items
      .filter((x: unknown) => x && typeof (x as ShotItem).path === "string" && typeof (x as ShotItem).text === "string")
      .map((x: ShotItem) => ({ path: x.path, modified: Number(x.modified) || 0, text: x.text }));
  } catch {
    return [];
  }
}
