import { CATALOGUE, aloneLine, addBlocked, isCorrection, judge, meaning, understand } from "../shared/intent";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

// Sentences that are NOT in the catalogue: different words, politeness, word order.
const SAY: Record<string, string[]> = {
  time: ["please tell me what time it is right now", "hey diablo what's the time", "could you check the time for me", "what's the time please", "tell me the time now", "yo what time is it", "I need to know the time", "can you tell me the time"],
  date: ["what's today's date please", "could you tell me the date", "which date is it today", "tell me what day it is", "what's the day today", "I want to know today's date"],
  list_alarms: ["can you show me my alarms please", "what alarms have I set", "are there any alarms I set", "please list my alarms", "which alarms do I have right now", "show me all the alarms I have", "I want to see my alarms", "tell me which alarms are active"],
  phone_status: ["how much battery do I have left", "what's my battery percentage", "can you check my battery level please", "how's my battery doing", "tell me how much battery is left", "how much space is left on my phone", "what's the storage situation on my phone", "check my storage please", "is my battery full"],
  space_report: ["I need to free up some space", "what's using up all my storage", "can you clean up my storage", "my phone storage is full what's taking space", "what's filling up my phone", "I want more space on my phone", "where has all my space gone"],
  list_recycle: ["show me the recycle bin please", "what's in my bin", "can you open the recycle folder", "let me see the deleted files", "what's in the trash folder", "show the things I deleted"],
  find_duplicates: ["can you find duplicate files for me", "are there any duplicate files on my phone", "look for duplicates please", "show me my duplicate files", "check whether I have duplicate files", "find me the repeated files"],
  tidy_downloads: ["can you tidy my downloads folder please", "organise the downloads", "please sort my downloads folder", "clean up my downloads for me", "put the downloads in order please"],
  undo_tidy: ["please undo the downloads tidy", "can you undo that tidy up", "put the downloads back please", "undo the organising of my downloads", "revert the tidy"],
  google_backup_now: ["please back up my data to google", "can you do a google backup now", "sync everything to google drive now", "run the google drive backup", "back me up to google"],
  guardian_scan_apps: ["can you scan my apps please", "are my apps safe", "check my apps for anything risky", "is any of my apps dangerous", "look for risky apps on my phone", "scan my phone for bad apps"],
  guardian_phone_health: ["how healthy is my phone right now", "can you check the health of my phone", "is my phone in good health", "give me my phone health report"],
  guardian_heavy_apps: ["which apps are draining my battery", "what is draining my battery so fast", "which app uses the most battery", "show me the apps eating my battery", "which apps use the most power"],
  guardian_storage_apps: ["which apps use the most space", "what are my biggest apps", "which app takes the most storage", "show me the apps that take most storage"],
  guardian_anomalies: ["is there anything unusual on my phone", "has anything strange happened on my phone", "any suspicious activity", "check my phone for anything weird", "notice anything odd on my phone"],
  guardian_data_usage: ["how much data have I used", "which apps are using my data", "show me my data usage please", "what's my data usage", "which app uses the most data"],
  guardian_device_report: ["give me the full phone report", "can you do a complete checkup of my phone", "I want a full device report", "run a full checkup please"],
  browser_close: ["close the browser please", "can you close all my tabs", "shut the browser now", "please close my browser tabs"],
};
let right = 0, total = 0;
const misses: string[] = [];
for (const [id, list] of Object.entries(SAY)) for (const s of list) { total++; const u = understand(s); if (u?.id === id) right++; else misses.push(`${s} → ${u?.id ?? "null"} (want ${id})`); }
console.log(`understood ${right} of ${total} new phrasings`); misses.forEach((m) => console.log("   miss:", m));
ok(right / total >= 0.92, `understands at least 92% of new phrasings (${right}/${total})`);
ok(CATALOGUE.every((e) => e.say.every((s) => understand(s)?.id === e.id)), "every starter phrasing understands itself" );

// details
const d = (s: string) => JSON.stringify(understand(s)?.cmd);
ok(d("turn on the flashlight") === '{"kind":"set_flashlight","on":true}' && d("switch the torch off please") === '{"kind":"set_flashlight","on":false}', "flashlight on/off");
ok(d("can you turn on do not disturb") === '{"kind":"set_do_not_disturb","on":true}' && d("turn off dnd") === '{"kind":"set_do_not_disturb","on":false}', "do not disturb on/off");
ok(d("set the volume to 40%") === '{"kind":"set_volume","stream":"media","percent":40}' && d("please put my ringer volume at 70 percent") === '{"kind":"set_volume","stream":"ring","percent":70}', "volume percentage");
ok(d("mute the sound") === '{"kind":"set_volume","stream":"media","percent":0}' && d("turn the volume up to max") === '{"kind":"set_volume","stream":"media","percent":100}', "volume words");
ok(d("make the screen brightness 30 percent") === '{"kind":"set_brightness","percent":30}' && d("dim the screen") === '{"kind":"set_brightness","percent":25}', "brightness");

// stays quiet on ordinary chat, questions about other things, and risky actions
const QUIET = ["what is the capital of france", "tell me a joke", "what time does the bank open tomorrow", "what's the date of the next election", "write me an email about my battery supplier", "explain how phone batteries work", "how much does a new phone cost", "show me a picture of a cat", "is my friend free tomorrow", "who is the president", "delete all my files", "call mum", "send my location to john", "remind me to call musa at 6", "set an alarm for 6:30", "how do i clean a laptop screen", "what is the best way to save money on data bundles in nigeria", "tell me about solar panels and batteries", "can you summarise this article about storage prices", "close the door", "turn on the light", "turn off all my alarms and delete my notes", "show"];
const loud = QUIET.filter((s) => understand(s) !== null);
ok(loud.length === 0, "stays quiet on ordinary chat and risky actions" + (loud.length ? ": " + loud.map((s) => `${s} → ${understand(s)!.id}`).join("; ") : ""));
ok(understand("a ".repeat(100)) === null && understand("") === null, "odd input is safe");

// learned phrasings extend it
ok(understand("wassup with my gadget") === null && understand("wassup with my gadget", [{ id: "phone_status", say: "wassup with my gadget" }])?.id === "phone_status", "learned phrasings are used");
ok(meaning("What's my battery doing?").includes("battery"), "cleaning keeps the meaning words");

// fusion: Diablo's reading next to the AI's
const J = (t: string, names: string[]) => judge(t, names.map((name) => ({ name, ok: true })));
ok(J("how much battery is left", ["phone_status"]).outcome === "agree", "same skill as the AI: agree");
const lrn = J("yo what's happening with my juice", ["phone_status"]);
ok(lrn.outcome === "learned" && lrn.learn?.id === "phone_status", "Diablo missed it, the AI used the skill: learn the sentence");
ok(J("what is the weather", ["web_search"]).outcome === "ai-only", "AI used something Diablo does not cover: nothing to compare");
ok(J("tidy my downloads", ["phone_status"]).outcome === "disagree" && !!J("tidy my downloads", ["phone_status"]).block, "different skill: remember the reading as wrong");
ok(J("my pin is 1234 show battery", ["phone_status"]).outcome === "ai-only", "nothing with numbers is learned");
ok(J("my password battery thing", ["phone_status"]).learn === undefined, "nothing that looks private is learned");
ok(J("how much battery is left", ["phone_status", "list_recycle"]).outcome === "ai-only", "several tools: not a clean comparison");
ok(isCorrection("no") && isCorrection("No, not that") && isCorrection("that's not what I asked") && !isCorrection("no problem, now show my alarms please thanks a lot"), "corrections recognised");
const bl = addBlocked([], meaning("how much battery is left").join(" "));
ok(understand("how much battery is left", [], bl) === null && understand("how much battery is left") !== null, "a blocked sentence is left to the AI");
ok(aloneLine(2, 1, 0) === "" && /handled 8 of 10/.test(aloneLine(8, 2, 1)) && /corrected me 1 time,/.test(aloneLine(8, 2, 1)), "handled-alone line");
if (bad) process.exit(1);
