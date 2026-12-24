'use strict';
// Draws the speed as a tiny tray icon: big number, small unit letter, white on dark. No fonts needed.
const G = {
  '0': ['111', '101', '101', '101', '111'], '1': ['010', '110', '010', '010', '111'], '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'], '4': ['101', '101', '111', '001', '001'], '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'], '7': ['111', '001', '010', '010', '010'], '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'], '.': ['0', '0', '0', '0', '1'],
  K: ['101', '101', '110', '101', '101'], M: ['10001', '11011', '10101', '10001', '10001'], G: ['111', '100', '101', '101', '111'], B: ['110', '101', '110', '101', '110'],
};
/** 850 -> {v:'850', u:'B'}, 1536 -> {v:'1.5', u:'K'}, 2.5e6 -> {v:'2.5', u:'M'} */
function short(bps) {
  let n = Math.max(0, Number(bps) || 0), u = 'B';
  for (const next of ['K', 'M', 'G']) { if (n < 1000) break; n /= 1024; u = next; }
  const v = n >= 100 ? String(Math.round(n)) : n >= 10 ? String(Math.round(n)) : (Math.round(n * 10) / 10).toString();
  return { v: v.slice(0, 3), u };
}
function bitmap(bps) {
  const W = 32, H = 32, buf = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) { buf[i * 4] = 0x1B; buf[i * 4 + 1] = 0x1D; buf[i * 4 + 2] = 0x1F; buf[i * 4 + 3] = 255; } // BGRA ink background
  const { v, u } = short(bps);
  const put = (rows, x0, y0, s) => rows.forEach((r, y) => [...r].forEach((c, x) => {
    if (c !== '1') return;
    for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) {
      const px = x0 + x * s + dx, py = y0 + y * s + dy;
      if (px >= 0 && px < W && py >= 0 && py < H) { const o = (py * W + px) * 4; buf[o] = buf[o + 1] = buf[o + 2] = 255; }
    }
  }));
  const s = v.length <= 2 ? 4 : 3;
  const width = [...v].reduce((a, ch) => a + G[ch][0].length * s + s, -s);
  let x = Math.floor((W - width) / 2);
  for (const ch of v) { put(G[ch], x, 2, s); x += G[ch][0].length * s + s; }
  const ug = G[u]; put(ug, Math.floor((W - ug[0].length * 3) / 2), 22, 3);
  return { buffer: buf, width: W, height: H };
}
module.exports = { short, bitmap };
