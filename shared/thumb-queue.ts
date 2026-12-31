/**
 * A waiting line for jobs where the NEWEST request goes first and only a few run at once. For thumbnails: while you scroll fast,
 * the tiles you have already passed are cancelled before they start, and the tiles on screen now are made first. Pure code.
 */
type Entry<T> = { key: string; run: () => Promise<T>; holders: number; started: boolean; promise: Promise<T | null>; resolve: (v: T | null) => void };
export type Handle<T> = { promise: Promise<T | null>; cancel: () => void };

export class LifoQueue<T> {
  private stack: Entry<T>[] = [];
  private byKey = new Map<string, Entry<T>>();
  private active = 0;
  constructor(private readonly max: number) {}

  /** Asks for a job. The same key shares one job. `cancel` only helps while the job has not started. */
  add(key: string, run: () => Promise<T>): Handle<T> {
    let e = this.byKey.get(key);
    if (!e) {
      let resolve!: (v: T | null) => void;
      const promise = new Promise<T | null>((r) => { resolve = r; });
      e = { key, run, holders: 0, started: false, promise, resolve };
      this.byKey.set(key, e);
      this.stack.push(e);
    } else if (!e.started) {
      this.stack = this.stack.filter((x) => x !== e);
      this.stack.push(e); // asked for again: it is the newest now
    }
    e.holders++;
    const mine = e;
    let done = false;
    void Promise.resolve().then(() => this.pump()); // a burst of requests is collected first, so the newest are started first
    return {
      promise: mine.promise,
      cancel: () => {
        if (done || mine.started) return;
        done = true;
        mine.holders--;
        if (mine.holders <= 0) {
          this.stack = this.stack.filter((x) => x !== mine);
          this.byKey.delete(mine.key);
          mine.resolve(null);
        }
      },
    };
  }

  private pump(): void {
    while (this.active < this.max && this.stack.length) {
      const e = this.stack.pop()!;
      e.started = true;
      this.active++;
      let p: Promise<T>;
      try { p = e.run(); } catch { p = Promise.reject(new Error("job failed")); }
      p.then((v) => e.resolve(v), () => e.resolve(null)).finally(() => {
        this.active--;
        this.byKey.delete(e.key);
        this.pump();
      });
    }
  }
}
