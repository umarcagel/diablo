// The phone side of "use the PC like a mouse and keyboard": finger movement to cursor movement, and a sender that never has
// more than one request on the way (every request is one encrypted connection), merging movements while it waits.

export type RemoteAction =
  | { k: "move"; dx: number; dy: number }
  | { k: "abs"; x: number; y: number }
  | { k: "click"; b?: "l" | "r" | "d" }
  | { k: "down"; b?: "l" | "r" }
  | { k: "up"; b?: "l" | "r" }
  | { k: "scroll"; dy: number }
  | { k: "text"; text: string }
  | { k: "key"; key: string };

/** A slow finger moves the cursor precisely, a fast flick crosses the screen. */
export function accelerate(dx: number, dy: number): { dx: number; dy: number } {
  const speed = Math.hypot(dx, dy);
  const f = 1.1 + Math.min(speed / 18, 1.9);
  return { dx: dx * f, dy: dy * f };
}

export type PostFn = (batch: RemoteAction[]) => Promise<{ ok: boolean; error?: string }>;

export function createSender(post: PostFn, onError: (msg: string) => void, gapMs = 60) {
  let queue: RemoteAction[] = [];
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const merge = (list: RemoteAction[]): RemoteAction[] => {
    const out: RemoteAction[] = [];
    for (const a of list) {
      const last = out[out.length - 1];
      if (a.k === "move" && last && last.k === "move") out[out.length - 1] = { k: "move", dx: last.dx + a.dx, dy: last.dy + a.dy };
      else if (a.k === "scroll" && last && last.k === "scroll") out[out.length - 1] = { k: "scroll", dy: last.dy + a.dy };
      else out.push(a);
    }
    return out;
  };

  const pump = async () => {
    timer = null;
    if (busy || !queue.length) return;
    busy = true;
    const batch = merge(queue).slice(0, 60);
    queue = [];
    try {
      const r = await post(batch);
      if (!r.ok) onError(r.error || "The PC did not answer.");
    } catch {
      onError("The PC did not answer.");
    } finally {
      busy = false;
      if (queue.length) timer = setTimeout(pump, gapMs);
    }
  };

  return {
    push(a: RemoteAction, now = false) {
      queue.push(a);
      if (queue.length > 400) queue = merge(queue).slice(-200);
      if (now) void pump();
      else if (!timer && !busy) timer = setTimeout(pump, gapMs);
    },
    pending: () => queue.length,
  };
}

/** The biggest picture of the PC screen that fits a box, keeping its shape. */
export function fitBox(cw: number, ch: number, iw: number, ih: number): { w: number; h: number } {
  if (!(cw > 0 && ch > 0 && iw > 0 && ih > 0)) return { w: Math.max(cw, 1), h: Math.max(ch, 1) };
  const s = Math.min(cw / iw, ch / ih);
  return { w: iw * s, h: ih * s };
}

export type View = { scale: number; tx: number; ty: number };

/** Keeps a zoomed picture from being dragged off the screen (it may never leave a gap at the edges). */
export function clampView(v: View, cw: number, ch: number, bw: number, bh: number, maxScale = 5): View {
  const scale = Math.max(1, Math.min(maxScale, v.scale));
  const mx = Math.max(0, (bw * scale - cw) / 2), my = Math.max(0, (bh * scale - ch) / 2);
  return { scale, tx: Math.max(-mx, Math.min(mx, v.tx)), ty: Math.max(-my, Math.min(my, v.ty)) };
}

/** Where on the PC screen (0 to 1 each way) a finger at px,py (inside the container) is touching, or null outside the picture. */
export function toPc(px: number, py: number, cw: number, ch: number, bw: number, bh: number, v: View): { x: number; y: number } | null {
  const u = (px - cw / 2 - v.tx) / v.scale, w = (py - ch / 2 - v.ty) / v.scale;
  const x = 0.5 + u / bw, y = 0.5 + w / bh;
  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x, y };
}

/** Zooms around a point of the container so the spot under the fingers stays under the fingers. */
export function zoomAt(v: View, factor: number, px: number, py: number, cw: number, ch: number): View {
  const scale = Math.max(1, Math.min(5, v.scale * factor));
  const k = scale / v.scale;
  const fx = px - cw / 2, fy = py - ch / 2;
  return { scale, tx: fx - (fx - v.tx) * k, ty: fy - (fy - v.ty) * k };
}
