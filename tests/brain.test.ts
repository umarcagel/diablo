import { isGeneral, isPrivate } from "../shared/brain/private";
import { ANSWER_THRESHOLD, factId, feedback, learn, mergeFacts, parseFacts, prune, recall, shareable, similarity, sureEnough, tokens, used, type Fact } from "../shared/brain/knowledge";
import { CURRICULUM, dueForStudy, emptyStudy, nextCursor, planStudy } from "../shared/brain/study";
import { readFileSync } from "fs";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
const T0 = 1_700_000_000_000, DAY = 86400000;
const A = "A rainbow forms when sunlight is refracted and reflected inside water droplets, splitting white light into its colours.";
const A2 = "Rainbows appear because water droplets refract and reflect sunlight, separating it into its different colours.";

ok(isPrivate("my pin is 4821") && isPrivate("password: hunter2") && isPrivate("card 4111 1111 1111 1111") && isPrivate("mail me at a.b@gmail.com") && isPrivate("call +234 803 123 4567") && isPrivate("key AIzaSyA1234567890abcdefghijklmnopqrstuvw"), "cards, pins, passwords, keys and contact details are private");
ok(!isPrivate("how does a rainbow form") && !isPrivate("what is the pin code of a lock in general"), "plain questions are not private");
ok(!isGeneral("what is my balance") && !isGeneral("what is the weather today") && !isGeneral("set an alarm for 6 and add a note") && isGeneral("how does a rainbow form"), "personal, time-sensitive and action requests are not general knowledge");

let f: Fact[] = [];
f = learn(f, "How does a rainbow form?", A, "gemini", T0);
ok(f.length === 1 && f[0].status === "tentative", "a provider answer is kept as tentative");
ok(recall(f, "how do rainbows form")?.confidence! < ANSWER_THRESHOLD, "a tentative answer is not used on its own yet");
f = learn(f, "how does a rainbow form", A2, "groq", T0 + 1000);
ok(f[0].status === "confirmed" && f[0].agree === 1, "a second source that agrees confirms it");
const r = recall(f, "how do rainbows form");
ok(sureEnough(r) && r!.fact.id === f[0].id, "a confirmed answer is used by Diablo itself, even when the question is worded a bit differently");
ok(recall(f, "how does a volcano form") === null || !sureEnough(recall(f, "how does a volcano form")), "a different question does not match");
ok(similarity("convert 5 km to miles", "convert 6 km to miles") === 0, "different numbers never match");
f = feedback(f, f[0].id, false); f = feedback(f, f[0].id, false);
ok(f[0].status === "disputed" && recall(f, "how does a rainbow form")!.confidence === 0, "answers the user marks wrong twice are disputed and no longer used");
ok(learn([], "what is my pin", "Your pin is 4821 which is private.", "gemini").length === 0 && learn([], "how does a rainbow form", "I'm sorry, I can't help with that request at all.", "gemini").length === 0, "private questions and refusals are never learned");
let g = learn([], "why is the sky blue", "The sky looks blue because air scatters short blue wavelengths of sunlight more than long red ones.", "gemini", T0);
for (let i = 0; i < 3; i++) g = feedback(g, g[0].id, true);
ok(g[0].status === "confirmed", "an answer that keeps working for the user becomes confirmed");
ok(used(g, g[0].id, T0 + 5)[0].uses === 1, "uses are counted");
ok(prune([{ ...g[0], status: "tentative", good: 0, uses: 0, updated: T0 - 70 * DAY }], T0).length === 1, "old unused answers are kept (nothing is forgotten by itself)");

// Devices share and merge without private things and without duplicates.
const phoneA = f.length ? learn([], "how does a rainbow form", A, "gemini", T0) : [];
const phoneB = learn([], "how does a rainbow form", A2, "groq", T0 + 10);
const m1 = mergeFacts(phoneA, shareable(phoneB));
ok(m1.facts.length === 1 && m1.facts[0].status === "confirmed", "two devices that learned the same thing from different sources confirm each other");
const m2 = mergeFacts(m1.facts, shareable(m1.facts));
ok(m2.added === 0 && m2.facts.length === 1, "merging again changes nothing");
const evil = [{ ...phoneB[0], id: "x", q: "what is my pin", a: "Your pin is 4821, keep it safe please." }, { ...phoneB[0], q: "tampered", a: A }];
ok(mergeFacts([], evil as Fact[]).facts.length === 0, "private or tampered entries from another device are refused");
ok(parseFacts("nonsense").length === 0 && parseFacts(JSON.stringify(f)).length === 1, "stored knowledge loads back");
ok(tokens("Hows the WiFi?").includes("wifi") && factId("how does a rainbow form") === factId("How do rainbows form?"), "questions that mean the same share one id");

// Study sessions.
const st = emptyStudy();
ok(dueForStudy(st, T0) && !dueForStudy({ ...st, last: T0 }, T0 + 5 * 3600000) && dueForStudy({ ...st, last: T0 }, T0 + 6 * 3600000), "a study session is due every 6 hours");
const lonely = learn([], "how does a rainbow form", A, "gemini", T0);
const jobs = planStudy(lonely, st, ["gemini", "groq"]);
ok(jobs[0].kind === "verify" && (jobs[0] as { avoid: string[] }).avoid.includes("gemini"), "answers with one source are re-checked by another provider first");
ok(!planStudy(lonely, st, ["gemini"]).some((j) => j.kind === "verify"), "with one provider nothing is verified against itself");
ok(jobs.some((j) => j.kind === "learn") && jobs.length <= 12 && !jobs.some((j) => j.kind === "learn" && /rainbow/i.test(j.q)), "new topics are added and already-known ones are skipped");
ok(CURRICULUM.every((q) => isGeneral(q)), "every study question is general (nothing personal is ever sent)");
ok(JSON.stringify(JSON.parse(readFileSync("desktop/src/curriculum.json", "utf8"))) === JSON.stringify(CURRICULUM), "the PC study list is the same as the phone's");
ok(nextCursor(st, jobs) !== st.cursor, "the next session starts on new topics");
if (bad) process.exit(1);
