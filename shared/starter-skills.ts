/**
 * The starter skill pack: ready-made general skills, switched on with one tap ("add the starter skills").
 * Every step is a sentence Diablo already understands on its own (no AI needed), and nothing here sends, deletes or calls.
 * They are added as ordinary skills: you can pause or delete any of them, and a deleted one is never added back.
 */
import { MAKE_PROMPT, parseSkill, riskOf, type Skill } from "./taught-skills";

export const STARTER_FROM = "starter pack";

/** The sentences Diablo understands by itself. The cookbook shows these to the AI so new skills use real abilities. */
export const KNOWN_STEPS = [
  "what is the time", "what is the date", "list my alarms", "how much battery is left", "what is using my storage",
  "find duplicate files", "show my recycle bin", "tidy my downloads", "undo the tidy", "back up to google now",
  "scan my apps for risks", "how healthy is my phone", "which apps use the most battery", "which apps take the most space",
  "anything unusual on my phone", "how much data have I used", "give me a full phone report", "close my browser tabs",
] as const;

type Raw = { name: string; say: string[]; steps: unknown[] };
const d = (t: (typeof KNOWN_STEPS)[number] | "daily summary" | "test yourself") => ({ do: t });
const s = (t: string) => ({ say: t });

export const STARTER: Raw[] = [
  // Daily routines
  { name: "Morning check", say: ["morning check", "start my day", "good morning diablo"], steps: [{ if: { var: "hour", op: "under", value: 12 }, then: [s("Good morning.")], else: [s("Here is your day so far.")] }, d("what is the date"), d("what is the time"), d("list my alarms"), d("how much battery is left")] },
  { name: "Evening check", say: ["evening check", "wind down my day"], steps: [s("Good evening."), d("how much battery is left"), d("what is using my storage"), d("list my alarms")] },
  { name: "Before bed", say: ["before bed check", "get ready for bed"], steps: [d("list my alarms"), d("how much battery is left"), s("Rest well.")] },
  { name: "Day recap", say: ["recap my day", "how did my day go"], steps: [d("daily summary"), d("how much data have I used")] },
  { name: "Weekday or weekend", say: ["is it a workday", "work or weekend"], steps: [{ if: { var: "weekend", op: "is", value: "yes" }, then: [s("It is the weekend.")], else: [s("It is a workday.")] }, d("what is the date")] },
  { name: "Day greeting", say: ["greet me properly", "start with a greeting"], steps: [{ if: { var: "hour", op: "under", value: 12 }, then: [s("Good morning.")], else: [{ if: { var: "hour", op: "under", value: 18 }, then: [s("Good afternoon.")], else: [s("Good evening.")] }] }, d("what is the time")] },
  { name: "Quick glance", say: ["quick glance", "give me the basics"], steps: [d("what is the time"), d("what is the date"), d("how much battery is left")] },
  { name: "What day is it", say: ["what day is it today", "remind me of the day"], steps: [d("what is the date"), d("what is the time")] },
  { name: "Alarm check", say: ["check my alarms", "are my alarms set"], steps: [d("list my alarms")] },
  { name: "Quick status", say: ["quick phone status", "phone in a nutshell"], steps: [d("how much battery is left")] },
  // Phone care
  { name: "Phone checkup", say: ["phone checkup", "check up on my phone"], steps: [d("how healthy is my phone"), d("how much battery is left"), d("what is using my storage")] },
  { name: "Storage check", say: ["storage check", "where did my space go"], steps: [d("what is using my storage"), d("which apps take the most space"), d("find duplicate files")] },
  { name: "Battery check", say: ["battery check", "why is my battery low"], steps: [d("how much battery is left"), d("which apps use the most battery")] },
  { name: "Security scan", say: ["security scan", "is my phone safe"], steps: [d("scan my apps for risks"), d("anything unusual on my phone"), d("how healthy is my phone")] },
  { name: "Data check", say: ["data check", "how much data am I using"], steps: [d("how much data have I used")] },
  { name: "Full phone report", say: ["full phone report", "tell me everything about my phone"], steps: [d("give me a full phone report")] },
  { name: "Heavy app hunt", say: ["hunt heavy apps", "find the heavy apps"], steps: [d("which apps use the most battery"), d("which apps take the most space")] },
  { name: "Odd things check", say: ["look for odd things", "anything strange going on"], steps: [d("anything unusual on my phone"), d("scan my apps for risks")] },
  { name: "Health and space", say: ["health and space", "health and storage check"], steps: [d("how healthy is my phone"), d("what is using my storage")] },
  { name: "Self check", say: ["run a self check", "check yourself"], steps: [d("test yourself"), d("how healthy is my phone")] },
  // Tidying and backups
  { name: "Free up space", say: ["help me free up space", "make some room"], steps: [d("find duplicate files"), d("show my recycle bin"), d("what is using my storage")] },
  { name: "Tidy up", say: ["tidy up now", "clean up my downloads"], steps: [d("tidy my downloads"), d("what is using my storage")] },
  { name: "Undo tidy", say: ["undo my tidy up", "put the tidied files back"], steps: [d("undo the tidy")] },
  { name: "Back up now", say: ["back up my phone now", "save a backup now"], steps: [d("back up to google now")] },
  { name: "Tidy and back up", say: ["tidy and back up", "clean up then back up"], steps: [d("tidy my downloads"), d("back up to google now")] },
  { name: "Clean sweep", say: ["do a clean sweep", "sweep my phone clean"], steps: [d("find duplicate files"), d("show my recycle bin"), d("tidy my downloads")] },
  { name: "Weekly care", say: ["weekly care", "weekly phone care"], steps: [d("give me a full phone report"), d("tidy my downloads"), d("back up to google now"), d("test yourself")] },
  { name: "Close browsers", say: ["close my browsers", "shut the browser tabs"], steps: [d("close my browser tabs")] },
  { name: "Everything check", say: ["check everything", "check it all"], steps: [d("give me a full phone report"), d("how much data have I used"), d("list my alarms"), d("back up to google now")] },
  { name: "Safe and sound", say: ["safe and sound check", "make sure all is well"], steps: [d("scan my apps for risks"), d("anything unusual on my phone"), d("how healthy is my phone"), d("back up to google now")] },
];

/** The pack as real skills (made by Diablo, switched on). A skill that fails the safety rules is simply left out. */
export function starterSkills(): Skill[] {
  const out: Skill[] = [];
  for (const raw of STARTER) {
    const k = parseSkill(raw, "diablo", STARTER_FROM);
    if (k && riskOf(k) === "free") out.push({ ...k, allowed: true, off: false });
  }
  return out;
}

/** The prompt for the AI that writes a new skill: the usual rules plus the cookbook (real abilities, examples, what already exists). */
export const makePromptWithCookbook = (what: string, have: readonly string[] = []): string =>
  `${MAKE_PROMPT(what).replace(/\nAnswer with the JSON only\.$/, "")}\n${cookbook(have)}\nAnswer with the JSON only.`;

export type StarterAdd = { list: Skill[]; added: Skill[]; kept: number };
/** Adds the pack. Skills the person already has, or deleted on purpose (gone), are never added again or changed. */
export function addStarter(mine: readonly Skill[], gone: readonly string[], now = Date.now()): StarterAdd {
  const list = mine.slice();
  const added: Skill[] = [];
  for (const k of starterSkills()) {
    if (gone.includes(k.id) || list.some((m) => m.id === k.id)) continue;
    const n = { ...k, at: now };
    list.push(n);
    added.push(n);
  }
  return { list, added, kept: list.length - added.length };
}

export const isStarterCmd = (text: string): boolean => {
  const t = String(text ?? "").toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  return t.split(" ").length <= 9 && /\b(starter|ready made|readymade)\b.*\b(skills?|pack)\b|\b(skills?|pack)\b.*\b(starter)\b/.test(t) && /\b(add|install|activate|get|give|switch on|turn on|enable|load|use)\b/.test(t);
};

export const starterReply = (r: StarterAdd): string =>
  r.added.length
    ? `I added ${r.added.length} starter skills. Try “${r.added[0].say[0]}” or “${r.added[5]?.say[0] ?? r.added[1]?.say[0]}”. Each uses only things I already do, none sends, deletes or calls, and you can pause or delete any of them in Menu > Skills.`
    : "You already have every starter skill (or you deleted the ones that are missing, and I will not add those back).";

/** The cookbook for the AI when it writes a new skill: the real abilities and two worked examples. */
export function cookbook(have: readonly string[] = []): string {
  const ex = [STARTER[0], STARTER[10]].map((r) => JSON.stringify(r)).join("\n");
  return [
    `Sentences the assistant understands by itself (use these exactly as "do" steps where they fit): ${KNOWN_STEPS.map((x) => `"${x}"`).join(", ")}, "daily summary", "test yourself".`,
    "A skill is useful when it chains several of these for one purpose (a routine, a checkup, a cleanup). Prefer these sentences over anything new, give it 2 to 4 short ways to ask for it, and keep it to 2 to 6 steps.",
    "Two examples of good skills:",
    ex,
    have.length ? `Do not repeat skills that already exist: ${have.slice(0, 60).join(", ")}.` : "",
  ].filter(Boolean).join("\n");
}
