/** Remembers where you stopped in files, notes and lists, and puts you back there. */
import { useCallback, useEffect, useRef, useState } from "react";

import { parsePositions, MIN_RESUME, setPosition, type PosMap } from "../shared/position";
import { kv } from "./storage";

const KEY = "diablo.pos.v1";
const OFF = "diablo.pos.off.v1";
let cache: PosMap | null = null;
let off: boolean | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

async function load(): Promise<PosMap> {
  if (cache) return cache;
  try {
    const raw = await kv.getItem(KEY);
    cache = raw ? parsePositions(JSON.parse(raw)) : {};
    off = (await kv.getItem(OFF)) === "1";
  } catch {
    cache = {};
  }
  return cache;
}

export async function savedPosition(key: string): Promise<number> {
  const m = await load();
  return off ? 0 : (m[key]?.y ?? 0);
}

export async function resumeEnabled(): Promise<boolean> {
  await load();
  return !off;
}
export async function setResumeEnabled(on: boolean): Promise<void> {
  off = !on;
  await kv.setItem(OFF, on ? "0" : "1").catch(() => undefined);
}

function flush() {
  timer = null;
  if (cache) void kv.setItem(KEY, JSON.stringify(cache)).catch(() => undefined);
}
export function rememberPosition(key: string, y: number) {
  if (off || !cache) return;
  cache = setPosition(cache, key, y, Date.now());
  if (!timer) timer = setTimeout(flush, 1000);
}
export const flushPositions = () => {
  if (timer) {
    clearTimeout(timer);
    flush();
  }
};

/**
 * Hook for a scrolling view. Pass the view's own "scroll to y" function (without animation).
 * Spread `onScroll` and `onContentSizeChange` on the view. `resumed` is true for a few seconds after we jumped back.
 * With `ready` false (still loading), render the view anyway; it just starts at the top.
 */
export function useResume(key: string | null, scrollTo: (y: number) => void) {
  const [saved, setSaved] = useState<number | null>(null);
  const [resumed, setResumed] = useState(false);
  const done = useRef(false);
  const where = useRef(0);
  const scroll = useRef(scrollTo);
  scroll.current = scrollTo;

  useEffect(() => {
    let live = true;
    done.current = false;
    setSaved(null);
    setResumed(false);
    if (!key) return;
    void load().then((m) => {
      if (!live) return;
      const y = off ? 0 : (m[key]?.y ?? 0);
      if (y < MIN_RESUME) done.current = true;
      setSaved(y);
    });
    const giveUp = setTimeout(() => {
      done.current = true;
    }, 2500);
    return () => {
      live = false;
      clearTimeout(giveUp);
      if (key && done.current) rememberPosition(key, where.current);
      flushPositions();
    };
  }, [key]);

  const onScroll = useCallback(
    (e: { nativeEvent: { contentOffset: { y: number } } }) => {
      where.current = e.nativeEvent.contentOffset.y;
      if (key && done.current) rememberPosition(key, where.current);
    },
    [key],
  );
  const onContentSizeChange = useCallback(
    (_w: number, h: number) => {
      if (done.current || saved == null) return;
      // Long lists draw in batches: keep nudging toward the saved spot until there is enough content to reach it.
      scroll.current(saved);
      if (h >= saved + 200) {
        done.current = true;
        setResumed(true);
        setTimeout(() => setResumed(false), 6000);
      }
    },
    [saved],
  );
  /** Call when the list is drawn again (after coming back from a note): jumps back to the last place. */
  const again = useCallback(() => {
    if (!key) return;
    void load().then((m) => {
      const y = off ? 0 : (m[key]?.y ?? 0);
      if (y < MIN_RESUME) return;
      setSaved(y);
      done.current = false;
      setTimeout(() => {
        done.current = true;
      }, 2500);
    });
  }, [key]);
  /** Call the moment your finger (or the fast-scroll handle) moves the list yourself: from then on the list is never pulled back to the saved place. */
  const userMoved = useCallback(() => {
    done.current = true;
    setSaved(null);
  }, []);
  const startOver = useCallback(() => {
    scroll.current(0);
    setResumed(false);
    if (key) rememberPosition(key, 0);
  }, [key]);
  return { onScroll, onContentSizeChange, scrollEventThrottle: 120, resumed, startOver, saved, again, userMoved };
}
