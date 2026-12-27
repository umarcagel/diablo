import { sameAnswer, secondCommand, secondOpinion } from "../shared/second";
import { createAsker } from "../shared/ask";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) bad++; };
ok(sameAnswer("1,670", "1670.0") && sameAnswer("Bob", "bob.") && !sameAnswer("12", "13") && !sameAnswer("", "1"), "sameAnswer");
ok(secondCommand("get a second opinion on whether 91 is prime")?.kind === "now" && secondCommand("turn off second opinion")?.kind === "off" && secondCommand("turn on the second opinion")?.kind === "on" && secondCommand("what time is it") === null, "commands");

const mk = (other: string, verdict: string, providers = 2) => createAsker({
  providers: async () => [{ id: "a", name: "A", chatUrl: "x", apiKey: "k", model: "m" }, { id: "b", name: "B", chatUrl: "y", apiKey: "k", model: "m" }].slice(0, providers),
  fetch: async (u, init) => {
    const body = JSON.parse(init.body); const q: string = body.messages.pop().content;
    const c = q.includes("Solution A:") ? verdict : other;
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: c } }] }) };
  },
}).ask;
const first = { text: "work\nANSWER: 42", provider: "a" };
(async () => {
  const agree = await secondOpinion(mk("ok\nANSWER: 42", ""), "q?", first);
  ok(agree.agree && /same answer/.test(agree.text) && agree.calls === 1, "agree says so");
  const pickA = await secondOpinion(mk("ok\nANSWER: 41", "VERDICT: A\nA checks out."), "q?", first);
  ok(!pickA.agree && !pickA.unsure && /ANSWER: 42/.test(pickA.text) && /different answers/.test(pickA.text) && pickA.calls === 2, "third pass picks first");
  const pickB = await secondOpinion(mk("other\nANSWER: 41", "VERDICT: B\nB is right."), "q?", first);
  ok(/ANSWER: 41/.test(pickB.text) && !pickB.unsure, "third pass picks other");
  const unsure = await secondOpinion(mk("ok\nANSWER: 41", "VERDICT: UNSURE"), "q?", first);
  ok(unsure.unsure && /not sure/.test(unsure.text) && /42/.test(unsure.text) && /41/.test(unsure.text), "unsure is said plainly");
  const noVerdict = await secondOpinion(mk("ok\nANSWER: 41", "blah"), "q?", first);
  ok(noVerdict.unsure, "no verdict = unsure");
  let threw = false; try { await secondOpinion(mk("x", "", 1), "q?", first); } catch { threw = true; }
  ok(threw, "only one AI = no second opinion");
  process.exit(bad ? 1 : 0);
})();
