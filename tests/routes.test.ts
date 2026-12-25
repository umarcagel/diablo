import { FEATURES } from "../shared/features";
import { brokenExamples, routeOf } from "../shared/routes";
import { featureFor, isRefusal, refusalFix } from "../shared/refusal";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

const withTry = FEATURES.filter((f) => f.try?.length);
ok(withTry.length >= 12, `features have example sentences (${withTry.length})`);
const broken = brokenExamples(FEATURES);
ok(broken.length === 0, "every example sentence reaches its handler without the AI" + (broken.length ? ": " + broken.join("; ") : ""));
ok(routeOf("what's the weather in Lagos") !== null || routeOf("weather in Lagos") === "web", "weather routes to the web skill");

ok(isRefusal("I cannot do that. I have no tool to run scripts.") && isRefusal("Sorry, but I'm unable to do this.") && !isRefusal("Done. I set the alarm for 7.") && !isRefusal(""), "refusals are recognised");
const fx = refusalFix("can you run a script for me", "I can't run scripts, I have no tool for that.", FEATURES);
ok(!!fx && fx.feature.id === "p-skills-taught" && /Try saying/.test(fx.text), "a refused script request points to taught skills");
ok(refusalFix("can you run a script", "Sure, here is what I found.", FEATURES) === null, "a normal answer is never changed");
ok(featureFor("how much wifi data did my phone use", FEATURES)?.id === "p-datause", "data questions point to Data use");
ok(featureFor("please do my taxes and invest my money", FEATURES) === null, "unrelated requests match nothing");
ok(refusalFix("book me a flight to Paris", "I cannot book flights.", FEATURES) === null, "a real inability is left alone");
import { MONTH, unusedFeatures } from "../shared/feature-use";
const D = 86_400_000; const now = 100 * D;
const feats = [{ title: "Notes", covers: ["menu:notes"] }, { title: "Alarms", covers: ["menu:alarms"] }, { title: "No screen", covers: [] }];
ok(unusedFeatures([{ k: "notes", at: 90 * D, min: 0 }], feats, now).length === 0, "no reminder until the app has been used for a month");
ok(unusedFeatures([{ k: "notes", at: 10 * D, min: 0 }, { k: "notes", at: 95 * D, min: 0 }], feats, now).join() === "Alarms", "lists only screens not opened this month");
ok(MONTH === 30 * D, "a month is 30 days");
if (bad) process.exit(1);
