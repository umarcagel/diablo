import { evidenceBlock, evidenceLines, rankPassages, splitPassages, terms, wantsEvidence, type Doc } from "../shared/evidence";
import { thinkHard } from "../shared/think";
import { createAsker } from "../shared/ask";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) bad++; };

const docs: Doc[] = [
  { source: "note", title: "Solar quote", text: "Quote from SunCo for the roof panels.\n\nThe installer said 12 panels at 340 dollars each, plus a 250 dollar fitting fee. Delivery is in March." },
  { source: "note", title: "Shopping", text: "Milk, bread, eggs and rice. Buy more rice for the weekend." },
  { source: "chat", title: "Trip planning", text: "You: when do we fly to Abuja?\n\nDiablo: Your flight to Abuja leaves on the 14th at 6:30 in the morning." },
  { source: "note", title: "Bank", text: "My card number is 4111 1111 1111 1111 and the pin is 1234 for the solar fitting payment." },
  { source: "file", title: "lease.pdf", text: "The lease runs for 24 months and the monthly rent is 900 dollars." },
];
ok(terms("the panels were installed").join(",") === "panel,install", `terms stem and drop stop words (${terms("the panels were installed").join(",")})`);
ok(splitPassages("A. ".repeat(10)).length >= 1 && splitPassages("x".repeat(2000)).every((p) => p.length <= 700), "passages are bounded");
ok(wantsEvidence("what did my note say about the solar panels") && wantsEvidence("what did the installer say in my files about the fitting fee") && !wantsEvidence("what is the capital of France"), "when to look");

const a = rankPassages("how much did the installer say each of my solar panels costs", docs);
ok(a[0]?.title === "Solar quote" && /340/.test(a[0].text), `finds the solar quote first (${a[0]?.title})`);
const b = rankPassages("when does my flight to Abuja leave", docs);
ok(b[0]?.source === "chat" && /14th/.test(b[0].text), "finds the chat");
const c = rankPassages("what is my monthly rent in the lease", docs);
ok(c[0]?.source === "file", "finds the file");
ok(!rankPassages("what is the solar fitting payment pin", docs).some((p) => /4111/.test(p.text)), "card and pin passages never leave");
ok(rankPassages("what is the capital of Peru", docs).length === 0, "nothing found, nothing returned");
ok(rankPassages("what is my card number", docs).length === 0, "private question returns nothing");
const blk = evidenceBlock(a);
ok(/Evidence from the person's own/.test(blk) && /\[1\]/.test(blk) && /may be incomplete/.test(blk) && evidenceBlock([]) === "", "block text");
ok(evidenceLines(a, 2).length >= 1 && evidenceLines(a)[0].startsWith("From your note"), "short lines");

(async () => {
  let seen = "";
  const ask = createAsker({ providers: async () => [{ id: "a", name: "A", chatUrl: "x", apiKey: "k", model: "m" }], fetch: async (_u, init) => { const q = JSON.parse(init.body).messages.pop().content; if (q.includes("Do NOT solve")) seen = q; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: q.includes("strict examiner") ? "OK" : "ANSWER: 4080" } }] }) }; } }).ask;
  await thinkHard(ask, "What would my 12 solar panels cost?", { evidence: blk });
  ok(seen.includes("340 dollars each"), "evidence is given to the thinking steps");
  process.exit(bad ? 1 : 0);
})();
