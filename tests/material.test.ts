import { answerActivity, aboutOwnStuff, parseActivityQuestion, parseSearchCommand, pickSnippets, snippetLine } from "../shared/material";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
const now = new Date(2026, 11, 21, 15, 0).getTime();
const at = (d: number, h: number) => new Date(2026, 11, d, h, 5).toISOString();
const log = [
  { at: at(20, 9), tool: "send_file", ok: true, summary: "Sent report.pdf to your other phone" },
  { at: at(21, 8), tool: "set_alarm", ok: true, summary: "Set an alarm for 6:30" },
  { at: at(21, 11), tool: "read_note", ok: true, summary: "Read the note “Solar quote”" },
];
const day = parseActivityQuestion("What did I do today?", now)!;
ok(day.kind === "span" && answerActivity(day, log, now).includes("Set an alarm for 6:30") && !answerActivity(day, log, now).includes("report.pdf"), "what did I do today lists only today");
ok(answerActivity(parseActivityQuestion("what did we do yesterday", now)!, log, now).includes("report.pdf"), "yesterday");
const last = parseActivityQuestion("when did I last send a file?", now)!;
ok(answerActivity(last, log, now).includes("yesterday") && answerActivity(last, log, now).includes("report.pdf"), "when did I last send a file");
ok(answerActivity(parseActivityQuestion("when did I last delete anything", now)!, log, now).startsWith("I can't find"), "honest when it is not there");
ok(answerActivity(day, [], now).includes("empty"), "empty log");
ok(parseActivityQuestion("what did I do to my phone wallpaper", now) === null && parseActivityQuestion("tell me a joke", now) === null, "other chat is left alone");

ok(JSON.stringify(parseSearchCommand("search my notes for solar quote")) === '{"q":"solar quote","scope":"notes"}', "search my notes for X");
ok(JSON.stringify(parseSearchCommand("find invoice in my files")) === '{"q":"invoice","scope":"files"}', "find X in my files");
ok(parseSearchCommand("look for school fees everywhere")?.scope === "everything", "everywhere");
ok(parseSearchCommand("find me a good recipe") === null && parseSearchCommand("search the web for solar") === null, "normal chat is not taken over");

const src = {
  notes: [{ title: "Solar quote", text: "Quote from Mr Ade for 5kVA inverter and 10 panels, total 3.2m naira" }, { title: "Groceries", text: "rice beans" }, { title: "PIN", text: "my pin is 4821 for the card" }],
  tasks: [{ title: "Pay the school fees" }],
  activity: log,
};
const s = pickSnippets("what was the quote for my solar inverter?", src);
ok(s.length >= 1 && s[0].source === "note" && snippetLine(s[0]).includes("5kVA"), "finds the right note for a question about my stuff");
ok(pickSnippets("what is a solar inverter?", src).length === 0, "general questions get nothing from your material");
ok(pickSnippets("what is my pin for the card", src).length === 0, "private-looking questions get nothing");
ok(pickSnippets("my card pin", { ...src, notes: [src.notes[2]] }).length === 0, "private-looking notes are never offered");
ok(pickSnippets("remind me about my school fees", src).some((x) => x.source === "task"), "tasks are found");
ok(aboutOwnStuff("what did I write about solar") && !aboutOwnStuff("how does solar work"), "knows what is about you");
if (bad) process.exit(1);
