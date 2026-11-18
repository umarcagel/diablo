/**
 * Speaks a reply one piece at a time and recovers when the phone's speech engine goes quiet.
 * Why: starting a speak straight after a stop is silently ignored by some engines, and queuing every
 * sentence at once means one dropped piece silences the rest and the screen waits forever.
 * The engine is injected so this logic can be tested without a phone.
 */
export type PieceHandlers = { onStart: () => void; onDone: () => void; onStopped: () => void; onError: () => void };
export type SpeechEngine = {
  speak(text: string, plain: boolean, handlers: PieceHandlers): void;
  stop(): void;
  /** Called before the last attempt, to wake the engine. */
  wake?(): void;
};
export type Timers = { set(fn: () => void, ms: number): unknown; clear(id: unknown): void };

export type SpeakEvent = { ok: boolean; reason: string; ms?: number };
export type Callbacks = {
  onSpeaking: () => void;
  /** Always called exactly once per play() unless it is stopped or replaced. failed = nothing could be spoken. */
  onFinished: (failed: boolean) => void;
  log?: (e: SpeakEvent) => void;
};

export const GAP_AFTER_STOP_MS = 250;
export const START_WAIT_MS = 3000;
export const MAX_ATTEMPTS = 3;

/** How long one piece may take before we assume the engine died. Slow speech is about 10 characters a second. */
export function pieceBudgetMs(text: string): number {
  return 6000 + Math.ceil(text.length / 8) * 1000;
}

export class SpeechQueue {
  private token = 0;
  private active = false;
  private timer: unknown = null;
  private lastStopAt = -Infinity;

  constructor(
    private engine: SpeechEngine,
    private timers: Timers,
    private now: () => number,
    private cb: Callbacks,
  ) {}

  get speaking(): boolean {
    return this.active;
  }

  private clear() {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
  }

  /** Stop at once. No "finished" callback: the caller decides what to show. */
  stop(): void {
    this.token++;
    this.clear();
    if (this.active) {
      this.active = false;
      this.lastStopAt = this.now();
      try {
        this.engine.stop();
      } catch {
        /* ignore */
      }
    }
  }

  play(pieces: string[], plainFirst = false): void {
    const wasActive = this.active;
    this.stop();
    if (wasActive) this.lastStopAt = this.now();
    const my = ++this.token;
    if (!pieces.length) {
      this.cb.onFinished(false);
      return;
    }
    this.active = true;
    this.cb.onSpeaking();
    const started = this.now();
    const wait = Math.max(0, GAP_AFTER_STOP_MS - (this.now() - this.lastStopAt));
    const begin = () => this.piece(my, pieces, 0, 1, plainFirst, started);
    if (wait > 0) this.timer = this.timers.set(begin, wait);
    else begin();
  }

  private finish(my: number, failed: boolean, reason: string, started: number) {
    if (my !== this.token) return;
    this.clear();
    this.active = false;
    this.lastStopAt = this.now();
    this.cb.log?.({ ok: !failed, reason, ms: this.now() - started });
    this.cb.onFinished(failed);
  }

  private piece(my: number, pieces: string[], i: number, attempt: number, plain: boolean, started: number) {
    if (my !== this.token) return;
    if (i >= pieces.length) return this.finish(my, false, "done", started);
    const text = pieces[i];
    let begun = false;
    let settled = false;
    const retry = (why: string) => {
      if (my !== this.token || settled) return;
      settled = true;
      this.clear();
      this.cb.log?.({ ok: false, reason: `${why} piece ${i + 1}/${pieces.length} attempt ${attempt}` });
      try {
        this.engine.stop();
      } catch {
        /* ignore */
      }
      if (attempt >= MAX_ATTEMPTS) {
        // give up on this piece; if nothing has been spoken at all, report failure so the text is shown
        if (i === 0) return this.finish(my, true, `gave up: ${why}`, started);
        return this.piece(my, pieces, i + 1, 1, plain, started);
      }
      if (attempt === MAX_ATTEMPTS - 1) {
        try {
          this.engine.wake?.();
        } catch {
          /* ignore */
        }
      }
      this.timer = this.timers.set(() => this.piece(my, pieces, i, attempt + 1, true, started), GAP_AFTER_STOP_MS);
    };
    const armStart = () => {
      this.clear();
      this.timer = this.timers.set(() => retry("no start"), START_WAIT_MS);
    };
    const armProgress = () => {
      this.clear();
      this.timer = this.timers.set(() => retry("stalled"), pieceBudgetMs(text));
    };
    armStart();
    this.engine.speak(text, plain, {
      onStart: () => {
        if (my !== this.token || settled) return;
        begun = true;
        armProgress();
      },
      onDone: () => {
        if (my !== this.token || settled) return;
        settled = true;
        this.clear();
        this.piece(my, pieces, i + 1, 1, plain, started);
      },
      onStopped: () => {
        // stopped by us (stop()/play()) is ignored through the token; a stop from outside counts as a failure of this piece
        if (my !== this.token || settled) return;
        retry("stopped by phone");
      },
      onError: () => retry(begun ? "error" : "error before start"),
    });
  }
}
