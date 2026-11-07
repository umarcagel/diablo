/**
 * Asking the person to approve something, safely.
 * - If Diablo is not on screen (for example the person is in Android settings), wait until they are back instead of showing a box nobody can see.
 * - Never wait forever: no answer means "no".
 * Everything that touches the phone is passed in, so the logic is tested without it.
 */
export type ConfirmDeps = {
  show: (message: string) => Promise<boolean>;
  isActive: () => boolean;
  /** calls back once when Diablo is on screen again; returns a function that stops waiting */
  onceActive: (cb: () => void) => () => void;
  setTimer?: (cb: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
  waitMs?: number;
  answerMs?: number;
};

export const CONFIRM_WAIT_MS = 60_000;
export const CONFIRM_ANSWER_MS = 120_000;

export function confirmSafely(message: string, deps: ConfirmDeps): Promise<boolean> {
  const setT = deps.setTimer ?? ((cb, ms) => setTimeout(cb, ms));
  const clearT = deps.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  return new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (v: boolean) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    const ask = () => {
      const timer = setT(() => finish(false), deps.answerMs ?? CONFIRM_ANSWER_MS);
      deps.show(message).then(
        (v) => (clearT(timer), finish(v)),
        () => (clearT(timer), finish(false)),
      );
    };
    if (deps.isActive()) return ask();
    let stop: () => void = () => {};
    const timer = setT(() => (stop(), finish(false)), deps.waitMs ?? CONFIRM_WAIT_MS);
    stop = deps.onceActive(() => {
      clearT(timer);
      if (!done) ask();
    });
  });
}
