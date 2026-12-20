/**
 * The creator ritual: a short private exchange only the maker can pass. Pure logic with injected helpers, unit tested.
 * Nothing here ever sees a stored password; the secret is checked by opening a sealed block, and the words typed during
 * the ritual are never returned for display or logging (the caller shows dots instead).
 */
export type RitualDeps = {
  /** True when the password and name open the sealed block. */
  open: (password: string, name: string) => Promise<boolean>;
  now: () => number;
  /** Persisted lock: when it ends (ms), 0 for none, plus the failed-try count. */
  loadLock: () => Promise<{ fails: number; until: number }>;
  saveLock: (v: { fails: number; until: number }) => Promise<void>;
  /** Called once when the person has proved it. */
  onProved: (name: string) => Promise<void>;
};

export type RitualReply = { show: string; reply: string; secret: boolean };

const PHRASE = "now will you humble yourself before your creator?";
export const LOCK_MS = 15 * 60 * 1000;
export const MAX_FAILS = 3;
const STALE_MS = 5 * 60 * 1000;

/** Capital letters and extra spaces do not matter; anything else does. */
export const isPhrase = (t: string): boolean => String(t ?? "").trim().replace(/\s+/g, " ").toLowerCase() === PHRASE;
export const isYes = (t: string): boolean => /^(?:yes|yeah|yep)?[\s,.!]*(?:i am|i'm)?(?:\s*your creator)?[\s.!]*$/i.test(String(t ?? "").trim()) && /\b(?:yes|yeah|yep|i am|i'm)\b/i.test(String(t ?? ""));

export function createRitual(d: RitualDeps) {
  let step: 0 | 1 | 2 | 3 = 0;
  let pw = "";
  let since = 0;
  const reset = () => { step = 0; pw = ""; };

  /** The reply to show, or null when the message is just an ordinary message. */
  async function handle(text: string, kind: "text" | "voice"): Promise<RitualReply | null> {
    const t = String(text ?? "");
    if (step !== 0 && d.now() - since > STALE_MS) reset();
    if (step === 0) {
      if (!isPhrase(t)) return null;
      const lock = await d.loadLock();
      if (lock.until > d.now()) return { show: t.trim(), reply: "Not now.", secret: false };
      step = 1; since = d.now();
      return { show: t.trim(), reply: "Are you my creator?", secret: false };
    }
    if (step === 1) {
      if (!isYes(t)) { reset(); return { show: t.trim(), reply: "Okay.", secret: false }; }
      step = 2; since = d.now();
      return { show: t.trim(), reply: "Prove it.", secret: true };
    }
    if (step === 2) {
      if (kind === "voice") return { show: "", reply: "Type it.", secret: true };
      pw = t.trim(); step = 3; since = d.now();
      return { show: "••••••••", reply: "What is your name?", secret: false };
    }
    // step 3: the name
    const password = pw;
    reset();
    let good = false;
    try { good = await d.open(password, t); } catch { good = false; }
    if (good) {
      await d.saveLock({ fails: 0, until: 0 });
      try { await d.onProved(t.trim()); } catch { /* the greeting still stands */ }
      return { show: "••••••••", reply: "Yes. You are the one who made me.", secret: false };
    }
    const lock = await d.loadLock();
    const fails = (lock.until > 0 && lock.until <= d.now() ? 0 : lock.fails) + 1;
    await d.saveLock(fails >= MAX_FAILS ? { fails: 0, until: d.now() + LOCK_MS } : { fails, until: 0 });
    return { show: "••••••••", reply: "That is not right.", secret: false };
  }
  return { handle, wantsSecret: () => step === 2, cancel: reset };
}
