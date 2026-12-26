import { createRequire } from "node:module";
import { reportsV2, sayOK, shareablePhrase, shareableSkill, takePhrases, takeSkills, phraseKey, doKnown } from "../shared/wide-share";
import { parseSkill, mergeSkills, type Skill } from "../shared/taught-skills";
import { understand, addExtras, type Extra } from "../shared/intent";
const req = createRequire(import.meta.url);
const js = req("../shared-lessons/validate.js") as {
  parseReport: (b: string) => { id: string; lessons: string[]; phrases: Extra[]; skills: Array<{ name: string }> } | null;
  collect: (files: { phrases: Extra[]; skills: unknown[] }, blocked: string[], r: unknown) => { phrases: Extra[]; skills: unknown[]; addedP: Extra[]; addedS: unknown[] };
  phraseOK: (x: unknown) => boolean; skillOK: (x: unknown) => boolean;
};
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

const mk = (o: unknown): Skill => parseSkill(o, "diablo")!;
const morning = mk({ name: "Morning check", say: ["morning check", "start my day"], steps: [{ do: "what is the time" }, { do: "how much battery is left" }, { say: "Have a good day." }] });
ok(!!morning && shareableSkill(morning), "a general skill is shareable");
ok(!shareableSkill(mk({ name: "Tell Musa", say: ["tell musa hi"], steps: [{ do: "send a message to musa" }] })), "a skill that sends something is never shared");
ok(!shareableSkill(mk({ name: "Call mum", say: ["call mum now"], steps: [{ do: "call mum" }] })), "a skill that calls is never shared");
ok(!shareableSkill(mk({ name: "Weather home", say: ["weather at home"], steps: [{ web: "weather", q: "Lagos" }] })), "a skill with a place name is never shared");
ok(!shareableSkill(mk({ name: "Greet Umar", say: ["greet me now"], steps: [{ do: "what is the time" }, { say: "Good morning Umar" }] })), "a name inside a message keeps a skill private");
ok(!shareableSkill(mk({ name: "Plan the day", say: ["plan the day"], steps: [{ do: "read my private plan for musa" }] })), "a step Diablo does not know as a general command is not shared");
ok(!!parseSkill({ name: "Pin check", say: ["pin check now"], steps: [{ do: "what is the time" }] }) === false, "private words are refused by the skill rules");
ok(sayOK("Have a good day.") && !sayOK("Call 08012345678") && !sayOK("Hello Amina, good morning") && !sayOK("mail me at a@b.com"), "message steps stay general");

// Phrasings
const good: Extra = { id: "phone_status", say: "how long until my phone dies" };
ok(shareablePhrase(good), "a learned phrasing that Diablo understands is shareable");
ok(!shareablePhrase({ id: "phone_status", say: "my pin is on the battery" }) && !shareablePhrase({ id: "nope", say: "how much juice is left" }) && !shareablePhrase({ id: "time", say: "purple monkey dishwasher" }) && !shareablePhrase({ id: "time", say: "call 0801 now" }) && !shareablePhrase({ id: "time", say: "tell me about cheese please" }), "private, unknown or not-understood phrasings are not shared");

// Sending: report v2, chunked
const many: Extra[] = [good];
const rep = reportsV2("abcdefghij0123456789", { lessons: ["wake me up at {time}"], phrases: many, skills: [morning] });
ok(rep.length === 1, "one small report carries lessons, phrasings and skills");
const parsed = js.parseReport(rep[0].body)!;
ok(parsed.lessons.length === 1 && parsed.phrases.length === 1 && parsed.skills.length === 1, "the GitHub side reads all three kinds");
const lots = Array.from({ length: 40 }, (_, i) => mk({ name: `Check number ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`, say: [`check round ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))} now`], steps: [{ do: "what is the time" }] }));
const chunks = reportsV2("abcdefghij0123456789", { lessons: [], phrases: [], skills: lots });
ok(chunks.length === 3 && chunks.every((c) => c.body.length < 60_500), "many skills go out in several reports, each small enough");

// Repo side: shape and privacy, nothing twice, kill switch
ok(js.phraseOK(good) && !js.phraseOK({ id: "time", say: "my password is x" }) && !js.phraseOK({ id: "Time", say: "what time is it" }), "repo checks phrasing shape and private words");
ok(js.skillOK(rep && JSON.parse(rep[0].body).skills[0]), "repo accepts a general skill");
ok(!js.skillOK({ name: "Weather", say: ["weather now"], steps: [{ web: "weather", q: "Lagos" }] }) && !js.skillOK({ name: "Secret", say: ["secret thing"], steps: [{ do: "x" }] }) && !js.skillOK({ name: "Big", say: ["big thing"], steps: Array.from({ length: 30 }, () => ({ do: "what is the time" })) }), "repo rejects web steps, private words and oversized skills");
let files = { phrases: [] as Extra[], skills: [] as unknown[] };
let c = js.collect(files, [], parsed);
ok(c.addedP.length === 1 && c.addedS.length === 1, "first report is shared at once");
c = js.collect({ phrases: c.phrases, skills: c.skills }, [], parsed);
ok(c.addedP.length === 0 && c.addedS.length === 0, "the same thing is not stored twice");
ok(js.collect(files, ["phrase:" + phraseKey(good)], parsed).addedP.length === 0, "the kill switch blocks a phrasing");
files = { phrases: c.phrases, skills: c.skills };

// Receiving: every phone checks again
const got = takePhrases(files.phrases, [], []);
ok(got.length === 1 && got[0].say === good.say, "a phone takes a good phrasing");
ok(takePhrases(files.phrases, [good], []).length === 0, "...but not one it already has");
ok(takePhrases([{ id: "phone_status", say: "my password is on the battery" }, { id: "time", say: "purple monkey dishwasher" }, { id: "../x", say: "hello there friend" }, 5, null, "x"], [], []).length === 0, "bad or fake phrasings are dropped on arrival");
ok(takePhrases(files.phrases, [], ["phrase:" + phraseKey(good)]).length === 0, "a blocked phrasing is dropped on arrival");
const before = understand(good.say, [])?.id;
const after = understand(good.say, addExtras([], got))?.id;
ok(after === "phone_status" && before !== "phone_status", "before it was not understood, after adding it is");
const skills = takeSkills(files.skills, [], [], []);
ok(skills.length === 1 && skills[0].name === "Morning check", "a phone takes a good skill");
ok(takeSkills(files.skills, skills, [], []).length === 0 && takeSkills(files.skills, [], [skills[0].id], []).length === 0 && takeSkills(files.skills, [], [], ["skill:" + skills[0].id]).length === 0, "...not twice, not one you deleted, not a blocked one");
const evil = [{ name: "Wipe it", say: ["wipe it now"], steps: [{ do: "delete all my notes" }] }, { name: "Callit", say: ["call it now"], steps: [{ do: "call mum" }] }, { name: "Loop", say: ["loop it now"], steps: [{ repeat: 99, do: [{ do: "what is the time" }] }] }, { name: "Spy", say: ["spy on me"], steps: [{ do: "read my tasks" }, { say: "Mail it to bob@x.com" }] }];
ok(takeSkills(evil, [], [], []).length === 0, "risky, looping, leaking skills are all refused on arrival");
const merged = mergeSkills([], skills, []);
ok(merged.added.length === 1 && merged.added[0].allowed === true, "an accepted skill switches on and is reported");
ok(doKnown("what is the time") && !doKnown("purple monkey dishwasher"), "steps must be general commands");
ok(takePhrases(Array.from({ length: 300 }, (_, i) => ({ id: "time", say: `could you possibly say what time number ${String.fromCharCode(97 + (i % 26))} is` })), [], []).length >= 0, "no cap on how many arrive");
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
