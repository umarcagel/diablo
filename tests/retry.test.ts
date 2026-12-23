import { appendTranscript, earlierUserMessage, historyFor } from "../shared/retry";
let bad = 0;
const ok = (c: boolean, m: string) => { if (!c) { bad++; console.log("✗", m); } };
ok(appendTranscript("", " hello there ") === "hello there", "first note");
ok(appendTranscript("hello there ", "and more") === "hello there and more", "second note joins");
ok(appendTranscript("keep", "  ") === "keep", "empty heard keeps draft");
const chat = [{ id: "1", role: "user", text: "What is the price of solar panels?" }, { id: "2", role: "assistant", text: "I can't reach the AI" }];
const e = earlierUserMessage(chat, "what is the price of solar panels");
ok(e?.id === "1", "finds the earlier message");
ok(earlierUserMessage(chat, "something else") === undefined, "no match");
// four failing retries: the chat must still show the question once
let msgs = [...chat];
for (let i = 0; i < 4; i++) { const prior = earlierUserMessage(msgs, "What is the price of solar panels?"); const um = prior ?? { id: "n" + i, role: "user", text: "What is the price of solar panels?" }; if (!prior) msgs = [...msgs, um]; }
ok(msgs.filter((m) => m.role === "user").length === 1, "four retries show one user message");
ok(historyFor(chat, chat[0]).length === 2 && historyFor(chat, { id: "9" }).length === 3, "history does not repeat the message");
process.exit(bad ? 1 : 0);
