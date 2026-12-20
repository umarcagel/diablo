import { createRitual, isPhrase, isYes, LOCK_MS } from "../shared/creator-ritual";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
let t = 1_000_000; let lock = { fails: 0, until: 0 }; let proved = "";
const mk = () => createRitual({
  open: async (p, n) => p === "right-password-1" && n.trim().toLowerCase() === "ada lovelace",
  now: () => t, loadLock: async () => lock, saveLock: async (v) => { lock = v; }, onProved: async (n) => { proved = n; },
});
const P = "Now will you humble yourself before your creator?";
ok(isPhrase(P) && isPhrase("  now  WILL you humble yourself before your creator?  ") && !isPhrase("Now will you humble yourself before your creator") && !isPhrase("now will you humble yourself"), "phrase: only capitals and spaces may differ");
ok(isYes("yes") && isYes("I am") && isYes("Yes I am.") && isYes("yes, i am") && !isYes("no") && !isYes("maybe") && !isYes("I am not"), "yes answers");
(async () => {
  let r = mk();
  ok((await r.handle("hello", "text")) === null && (await r.handle("yes", "text")) === null, "ordinary messages are left alone");
  ok((await r.handle(P, "text"))?.reply === "Are you my creator?", "phrase starts it");
  ok((await r.handle("no", "text"))?.reply === "Okay." && (await r.handle("yes", "text")) === null, "anything but yes ends it");
  await r.handle(P, "text");
  const pr = await r.handle("yes I am", "text");
  ok(pr?.reply === "Prove it." && pr.secret && r.wantsSecret(), "asks for the proof, masked");
  ok((await r.handle("spoken", "voice"))?.reply === "Type it." && r.wantsSecret(), "the password cannot be spoken");
  const nm = await r.handle("right-password-1", "text");
  ok(nm?.reply === "What is your name?" && nm.show === "••••••••" && !r.wantsSecret(), "password is never shown");
  const done = await r.handle("Ada Lovelace", "text");
  ok(done?.reply === "Yes. You are the one who made me." && proved === "Ada Lovelace" && done.show === "••••••••", "right words: Diablo knows");
  // wrong tries and lock
  for (let i = 0; i < 3; i++) {
    await r.handle(P, "text"); await r.handle("yes", "text"); await r.handle("wrong-password-x", "text");
    const w = await r.handle("Ada Lovelace", "text");
    ok(w?.reply === "That is not right.", `wrong try ${i + 1} gives no hint`);
  }
  ok(lock.until === t + LOCK_MS && (await r.handle(P, "text"))?.reply === "Not now.", "three wrong tries lock it for 15 minutes");
  t += LOCK_MS + 1;
  ok((await r.handle(P, "text"))?.reply === "Are you my creator?", "the lock ends by itself");
  t += 6 * 60 * 1000;
  ok((await r.handle("yes", "text")) === null, "an old half-finished ritual is dropped");
  if (bad) process.exit(1);
})();
