/**
 * Reading a big text file in pieces: a piece can end in the middle of a letter that takes several bytes
 * (any non-English letter, an emoji). Decoding each piece alone would damage that letter. This keeps the
 * unfinished bytes for the next piece. Pure, unit tested.
 */
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const LOOKUP = (() => {
  const t = new Int16Array(128).fill(-1);
  for (let i = 0; i < 64; i++) t[B64.charCodeAt(i)] = i;
  return t;
})();

export function base64ToBytes(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  let bits = 0;
  let acc = 0;
  for (let i = 0; i < clean.length; i++) {
    acc = (acc << 6) | LOOKUP[clean.charCodeAt(i)];
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 0xff;
      acc &= (1 << bits) - 1;
    }
  }
  return o === out.length ? out : out.subarray(0, o);
}

export class Utf8Stream {
  private tail: number[] = [];
  /** Text for these bytes. The last unfinished letter (if any) waits for the next call. */
  push(bytes: Uint8Array): string {
    let b = bytes;
    if (this.tail.length) {
      const joined = new Uint8Array(this.tail.length + bytes.length);
      joined.set(this.tail);
      joined.set(bytes, this.tail.length);
      b = joined;
      this.tail = [];
    }
    let end = b.length;
    // find an unfinished letter at the end: a lead byte whose continuation bytes have not all arrived
    for (let back = 1; back <= 3 && back <= b.length; back++) {
      const c = b[b.length - back];
      if ((c & 0xc0) === 0x80) continue; // continuation byte, keep looking for its lead
      const need = c >= 0xf0 ? 4 : c >= 0xe0 ? 3 : c >= 0xc0 ? 2 : 1;
      if (need > back) end = b.length - back;
      break;
    }
    if (end < b.length) this.tail = Array.from(b.subarray(end));
    return decode(b, end);
  }
  /** Whatever was left over, as replacement characters (the file ended in a broken letter). */
  end(): string {
    const t = this.tail;
    this.tail = [];
    return t.length ? "\uFFFD" : "";
  }
}

function decode(b: Uint8Array, end: number): string {
  const parts: string[] = [];
  let codes: number[] = [];
  const flush = () => {
    if (codes.length) parts.push(String.fromCharCode.apply(null, codes as unknown as number[]));
    codes = [];
  };
  for (let i = 0; i < end; ) {
    const c = b[i];
    let cp: number;
    if (c < 0x80) { cp = c; i++; }
    else if (c >= 0xc2 && c < 0xe0 && i + 1 < end && (b[i + 1] & 0xc0) === 0x80) { cp = ((c & 0x1f) << 6) | (b[i + 1] & 0x3f); i += 2; }
    else if (c >= 0xe0 && c < 0xf0 && i + 2 < end && (b[i + 1] & 0xc0) === 0x80 && (b[i + 2] & 0xc0) === 0x80) { cp = ((c & 0x0f) << 12) | ((b[i + 1] & 0x3f) << 6) | (b[i + 2] & 0x3f); i += 3; }
    else if (c >= 0xf0 && c < 0xf5 && i + 3 < end && (b[i + 1] & 0xc0) === 0x80 && (b[i + 2] & 0xc0) === 0x80 && (b[i + 3] & 0xc0) === 0x80) { cp = ((c & 0x07) << 18) | ((b[i + 1] & 0x3f) << 12) | ((b[i + 2] & 0x3f) << 6) | (b[i + 3] & 0x3f); i += 4; }
    else { cp = 0xfffd; i++; }
    if (cp > 0xffff) { cp -= 0x10000; codes.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff)); }
    else codes.push(cp);
    if (codes.length >= 8192) flush();
  }
  flush();
  return parts.join("");
}
