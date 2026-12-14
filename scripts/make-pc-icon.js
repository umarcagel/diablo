// Draws desktop/assets/icon.png (a terracotta rounded square with a white D). Run: node scripts/make-pc-icon.js
const zlib = require('zlib'); const fs = require('fs'); const path = require('path');
const N = 256; const px = Buffer.alloc(N * N * 4);
const inRound = (x, y, r) => { const cx = Math.min(Math.max(x, r), N - 1 - r); const cy = Math.min(Math.max(y, r), N - 1 - r); return (x - cx) ** 2 + (y - cy) ** 2 <= r * r; };
const inD = (x, y) => {
  if (x >= 78 && x <= 112 && y >= 64 && y <= 192) return true;            // stem
  const cx = 112, cy = 128; const d = Math.hypot(x - cx, y - cy);          // bowl
  return x > cx && d <= 64 && d >= 30;
};
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  const o = (y * N + x) * 4;
  if (!inRound(x, y, 56)) { px[o + 3] = 0; continue; }
  const w = inD(x, y);
  px[o] = w ? 255 : 201; px[o + 1] = w ? 255 : 100; px[o + 2] = w ? 255 : 66; px[o + 3] = 255;
}
const raw = Buffer.alloc((N * 4 + 1) * N);
for (let y = 0; y < N; y++) { raw[y * (N * 4 + 1)] = 0; px.copy(raw, y * (N * 4 + 1) + 1, y * N * 4, (y + 1) * N * 4); }
const crcT = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
fs.writeFileSync(path.join(__dirname, '..', 'desktop', 'assets', 'icon.png'), png);
