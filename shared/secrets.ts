/**
 * Crypto secrets stay on the phone: recovery phrases (12/15/18/21/24 words), private keys, wallet addresses.
 * `hasCryptoSecret` says whether text holds any; `redactSecrets` hides them before anything is sent to an AI.
 */
import { BIP39_WORDS } from "./bip39-words";

const ADDRESS_AND_KEY: RegExp[] = [
  /\b0x[a-fA-F0-9]{40}\b/g, // Ethereum-style address
  /\b(?:0x)?[a-fA-F0-9]{64}\b/g, // 32-byte private key / hash
  /\b(?:bc1|tb1)[a-z0-9]{25,62}\b/gi, // Bitcoin bech32 address
  /\b[13][a-km-zA-HJ-NP-Z1-9]{25,34}\b/g, // Bitcoin legacy address
  /\b[5KL][1-9A-HJ-NP-Za-km-z]{50,51}\b/g, // Bitcoin WIF private key
  /\b[xyzt](?:prv|pub)[1-9A-HJ-NP-Za-km-z]{100,112}\b/g, // extended keys
  /\b[1-9A-HJ-NP-Za-km-z]{43,88}\b/g, // Solana address / secret key
  /\b(?:cosmos|osmo|cro|bnb|ltc|addr|terra)1[a-z0-9]{30,70}\b/g, // other chains
  /\b(?:T|r|D|X|4)[1-9A-HJ-NP-Za-km-z]{25,34}\b(?=[^A-Za-z0-9]|$)/g, // Tron / XRP / Doge style (loose)
];

const KEYWORD = /\b(?:seed phrase|secret phrase|recovery phrase|secret recovery|mnemonic|private key|secret key|wallet address|crypto wallet|metamask|trust ?wallet|keystore|wallet backup|passphrase)\b/i;

function tokens(text: string): { word: string; start: number; end: number }[] {
  const out: { word: string; start: number; end: number }[] = [];
  for (const m of text.matchAll(/[A-Za-z]+/g)) out.push({ word: m[0].toLowerCase(), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  return out;
}

/** Ranges of text where 12 words in a row are (almost all) recovery-phrase words. */
function phraseRanges(text: string): [number, number][] {
  const t = tokens(text);
  const is = t.map((x) => (BIP39_WORDS.has(x.word) ? 1 : 0));
  const cover = new Array<boolean>(t.length).fill(false);
  let sum = 0;
  for (let i = 0; i < t.length; i++) {
    sum += is[i];
    if (i >= 12) sum -= is[i - 12];
    if (i >= 11 && sum >= 11) for (let j = i - 11; j <= i; j++) if (is[j]) cover[j] = true;
  }
  const ranges: [number, number][] = [];
  let i = 0;
  while (i < t.length) {
    if (!cover[i]) { i++; continue; }
    let j = i;
    while (j + 1 < t.length && cover[j + 1]) j++;
    ranges.push([t[i].start, t[j].end]);
    i = j + 1;
  }
  return ranges;
}

export function hasCryptoSecret(text: string): boolean {
  if (!text) return false;
  if (phraseRanges(text).length > 0) return true;
  for (const re of ADDRESS_AND_KEY) {
    re.lastIndex = 0;
    if (re.test(text)) return true;
  }
  return KEYWORD.test(text);
}

export const HIDDEN = "[private: kept on this phone]";

/** The same text with recovery phrases, keys and addresses hidden. Lines that name a phrase or key are hidden along with the line after. */
export function redactSecrets(text: string): string {
  if (!text || !hasCryptoSecret(text)) return text;
  let out = text;
  const ranges = phraseRanges(out);
  for (let k = ranges.length - 1; k >= 0; k--) out = out.slice(0, ranges[k][0]) + HIDDEN + out.slice(ranges[k][1]);
  for (const re of ADDRESS_AND_KEY) out = out.replace(re, HIDDEN);
  if (KEYWORD.test(out)) {
    const lines = out.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (KEYWORD.test(lines[i])) {
        lines[i] = HIDDEN;
        if (i + 1 < lines.length) { lines[i + 1] = HIDDEN; i++; }
      }
    }
    out = lines.join("\n");
  }
  return out;
}
