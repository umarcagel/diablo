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
