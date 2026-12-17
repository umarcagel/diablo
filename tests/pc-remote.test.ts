import { accelerate, createSender, type RemoteAction } from "../shared/pc-remote";

let bad = 0;
const check = (name: string, ok: boolean) => { if (!ok) bad++; console.log(`${ok ? "✓" : "✗"} ${name}`); };

const slow = accelerate(1, 0); const fast = accelerate(40, 0);
check("slow movement is a little faster than the finger, fast movement much faster", slow.dx > 1 && slow.dx < 1.5 && fast.dx / 40 > slow.dx);

(async () => {
  const batches: RemoteAction[][] = [];
  let release: (() => void) | null = null;
  const s = createSender((b) => new Promise((res) => { batches.push(b); release = () => res({ ok: true }); }), () => {}, 5);
  s.push({ k: "move", dx: 1, dy: 1 }, true);
  s.push({ k: "move", dx: 2, dy: 2 }); s.push({ k: "move", dx: 3, dy: 3 }); s.push({ k: "click" }); s.push({ k: "move", dx: 4, dy: 4 });
  await new Promise((r) => setTimeout(r, 30));
  check("only one request is on the way at a time", batches.length === 1);
  (release as unknown as () => void)();
  await new Promise((r) => setTimeout(r, 30));
  check("queued moves are merged and the click keeps its place", batches.length === 2 && JSON.stringify(batches[1]) === JSON.stringify([{ k: "move", dx: 5, dy: 5 }, { k: "click" }, { k: "move", dx: 4, dy: 4 }]));
  (release as unknown as () => void)();
  let err = "";
  const s2 = createSender(async () => ({ ok: false, error: "off" }), (m) => { err = m; }, 5);
  s2.push({ k: "key", key: "enter" }, true);
  await new Promise((r) => setTimeout(r, 20));
  check("errors from the PC reach the screen", err === "off");
  if (bad) process.exit(1);
})();
