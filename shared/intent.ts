import { fixTypos, numberWords } from "./fuzzy";
/**
 * Diablo's own understanding of what you mean, with no internet and no AI model.
 * The strict patterns in offline.ts only know a few exact sentences. This engine is the fallback behind them: it cleans a
 * sentence (fillers, politeness, contractions, synonyms), compares its meaning with many example phrasings of each skill,
 * pulls out simple details (on/off, a percentage), and returns the same commands the strict patterns return.
 * Only safe, reversible or read-only things are understood this way. Anything that deletes, sends or calls keeps its
 * strict patterns and its confirmation. When unsure it stays quiet and returns null (the AI, or you, take it from there).
 */
import type { OfflineCommand, PhoneCommand } from "./offline";

export type Command = PhoneCommand | OfflineCommand;
export type Understood = { id: string; cmd: Command; score: number };
export type Extra = { id: string; say: string };

// ---------------------------------------------------------------- cleaning
const CONTRACTIONS: [RegExp, string][] = [
  [/\b(what|who|where|how|that|there|here|it|he|she|let)'s\b/g, "$1 is"], [/\bi'm\b/g, "i am"], [/\bi've\b/g, "i have"], [/\bi'd\b/g, "i would"], [/\bi'll\b/g, "i will"],
  [/\b(don|doesn|didn|isn|aren|wasn|can|couldn|won|wouldn|shouldn)'t\b/g, "$1 not"], [/\bgimme\b/g, "give me"], [/\bwanna\b/g, "want to"], [/\bgonna\b/g, "going to"], [/\bcan not\b/g, "cannot"],
];
const FILLER = new Set(("a an the my me i you your yours it its is are am was were be been being do does did can could would will shall should may might please kindly just to of for on in at that this these those there some any with and or so now then hey hi hello diablo ok okay " +
  "right again quickly fast real really actually maybe perhaps like want need help go ahead let us lets us we our up out about into onto also too very more still yet already whether if have has get got doing ever once twice thanks thank").split(" "));
const WH = new Set(["what", "which", "how", "when", "where", "who", "whom", "whose", "why"]);

const SYN: Record<string, string> = {};
const group = (canon: string, list: string): void => { for (const w of list.split(" ")) SYN[w] = canon; };
group("show", "show display list read see view reveal give tell open check look watch find");
group("battery", "battery charge charged charging power juice");
group("storage", "storage space memory disk capacity");
group("tidy", "clean clear tidy organize organise sort arrange declutter cleanup tidying cleaning clearing organizing");
group("app", "app apps application applications program programs");
group("recycle", "bin trash recycle rubbish garbage deleted");
group("duplicate", "duplicate duplicates copies repeated identical double doubles twin twins");
group("time", "time clock hour hours");
group("date", "date day days today todays today's");
group("alarm", "alarm alarms timer timers");
group("phone", "phone device mobile handset cell smartphone");
group("use", "drain draining drains hog hogs eat eating eats consume consuming consumes use uses using usage used");
group("most", "most biggest largest big greatest top worst hungry");
group("odd", "unusual strange odd weird suspicious abnormal anomaly anomalies fishy unexpected");
group("risky", "risky dangerous unsafe harmful malicious virus malware threat threats bad shady spyware");
group("backup", "backup backups save sync upload copy");
group("google", "google drive cloud");
group("close", "close shut quit exit kill dismiss");
group("browser", "browser browsers tab tabs");
group("health", "healthy health condition fine working wellbeing");
group("data", "data internet bandwidth");
group("full", "full complete entire whole detailed overall everything total");
group("report", "report summary overview checkup rundown status");
group("scan", "scan scanning inspect audit");
group("undo", "undo revert reverse rollback restore");
group("download", "download downloads");
group("left", "left remaining remain remains");

const stem = (w: string): string => (w.length > 4 && w.endsWith("ies") ? w.slice(0, -3) + "y" : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

/** A sentence as a small set of meaning words. */
export function meaning(input: string): string[] {
  let t = String(input ?? "").toLowerCase().replace(/[’`]/g, "'");
  for (const [r, s] of CONTRACTIONS) t = t.replace(r, s);
  t = t.replace(/[^a-z0-9% ]+/g, " ");
  const out: string[] = [];
  for (const raw of t.split(/\s+/).filter(Boolean)) {
    if (FILLER.has(raw)) continue;
    const w = SYN[raw] ?? SYN[stem(raw)] ?? stem(raw);
    if (!w || FILLER.has(w)) continue;
    if (WH.has(w)) continue;
    if (!out.includes(w)) out.push(w);
  }
  return out;
}

// ---------------------------------------------------------------- the catalogue
type Entry = { id: string; cmd: Command; say: string[] };
const E = (id: string, cmd: Command, say: string[]): Entry => ({ id, cmd, say });

export const CATALOGUE: Entry[] = [
  E("time", { kind: "time" }, ["what time is it", "tell me the time", "what is the time now", "do you know the time", "time please", "how late is it", "got the time", "check the clock", "what is the current time", "what time is it right now", "can you tell me what time it is", "what is the time"]),
  E("date", { kind: "date" }, ["what is the date today", "what day is it", "today's date", "which day is today", "tell me today's date", "what is today's date", "what is the date", "what is today", "what day of the week is it", "what is the current date", "do you know today's date"]),
  E("list_alarms", { kind: "list_alarms" }, ["show my alarms", "what alarms do i have", "list all alarms", "which alarms are set", "do i have any alarms", "check my alarms", "are there any alarms set", "what timers are running", "show me my timers", "what alarms are active", "tell me my alarms", "which alarm is set", "any alarms set", "read out my alarms", "what alarm have i set"]),
  E("phone_status", { kind: "phone_status" }, ["how is my phone", "battery level", "how much battery is left", "how much battery do i have", "what is my battery at", "is my phone charged", "how much storage is left", "how much space do i have left", "what is my battery level", "check my battery", "how is my battery", "what percent is my battery", "how charged is my phone", "how much charge is left", "how much storage do i have", "is my battery low", "check my storage", "check my storage space", "how much space is left", "what is the storage situation", "how much free space is on my phone", "battery status", "storage left", "tell me my battery percentage", "how much is my battery"]),
  E("space_report", { kind: "space_report" }, ["free up space", "what is using my storage", "what is taking up space", "my storage is full", "clean up my phone", "why is my storage full", "storage report", "where did my storage go", "what is filling my phone", "free up some storage", "make some space on my phone", "my phone is full", "i am running out of storage", "what is eating my space", "my storage is full", "my phone storage is full", "where has my space gone", "where did my space go", "help me free up storage", "what is hogging my storage", "show me what takes space", "space report", "how can i get more space", "my phone has no space left"]),
  E("list_recycle", { kind: "list_recycle" }, ["show the recycle folder", "what is in the recycle bin", "open diablo recycle", "show deleted files", "look in the bin", "show me what i deleted", "what did i delete recently", "see the trash", "open the recycle bin", "what is in the trash", "show my recycle bin", "check the recycle folder", "deleted files list"]),
  E("find_duplicates", { kind: "find_duplicates" }, ["find duplicate files", "show duplicates", "do i have duplicate files", "look for copies of the same file", "find repeated files", "any duplicate files", "check for duplicates", "show me the same files twice", "which files are duplicated", "find identical files", "look for double files", "scan for duplicate files", "list duplicate files"]),
  E("tidy_downloads", { kind: "tidy_downloads" }, ["tidy my downloads", "organize my downloads folder", "sort my downloads", "clean up downloads", "arrange downloads into folders", "tidy up the downloads folder", "put my downloads in order", "organise my download folder", "sort out my downloads", "clean my downloads folder", "declutter my downloads"]),
  E("undo_tidy", { kind: "undo_tidy" }, ["undo the tidy", "undo tidy downloads", "put my downloads back", "revert the downloads tidy", "undo the downloads clean up", "undo the organising", "restore my downloads as they were", "put the downloads back how they were", "undo what you did to my downloads", "reverse the download sort"]),
  E("google_backup_now", { kind: "google_backup_now" }, ["back up to google now", "backup my data to google drive", "sync to drive now", "save a backup to google", "run a google backup", "back up everything to google", "backup to drive", "make a google drive backup", "upload a backup to google", "do a backup now", "back up now"]),
  E("guardian_scan_apps", { kind: "guardian_scan_apps" }, ["scan my apps", "check my apps for risks", "are any of my apps risky", "look for dangerous apps", "scan installed apps", "are my apps safe", "check my apps for malware", "is any app suspicious", "do i have any risky apps", "scan my phone for risky apps", "is there a virus on my phone", "check if my apps are safe", "any bad apps on my phone", "audit my apps"]),
  E("guardian_phone_health", { kind: "guardian_phone_health" }, ["check phone health", "is my phone healthy", "how healthy is my phone", "phone health report", "how is my phone's health", "give me a phone health check", "is my phone in good condition", "check how my phone is doing", "run a health check", "phone health check"]),
  E("guardian_heavy_apps", { kind: "guardian_heavy_apps" }, ["which apps use the most battery", "what is draining my battery", "battery hogs", "apps using lots of battery", "which apps drain my battery", "what is eating my battery", "which app is using my battery", "why is my battery draining so fast", "what uses the most power", "show me the apps that drain the battery", "what is killing my battery", "biggest battery users"]),
  E("guardian_storage_apps", { kind: "guardian_storage_apps" }, ["which apps take the most storage", "biggest apps", "apps using lots of space", "which apps are the biggest", "what apps take up the most space", "show the largest apps", "which apps use the most storage", "what app is the biggest", "heaviest apps by size", "what are the biggest apps", "which are my biggest apps"]),
  E("guardian_anomalies", { kind: "guardian_anomalies" }, ["anything unusual on my phone", "is anything strange on my phone", "any odd activity", "check for anomalies", "has anything weird happened on my phone", "is there anything suspicious on my phone", "any unusual activity today", "check for unusual activity", "is something odd going on with my phone", "notice anything strange"]),
  E("guardian_data_usage", { kind: "guardian_data_usage" }, ["how much data have i used", "which apps use my data", "data usage", "mobile data usage", "how much internet have i used", "what is using my data", "show my data usage", "which app uses the most data", "check my data usage", "how much data did i use this week", "data usage report"]),
  E("guardian_device_report", { kind: "guardian_device_report" }, ["full phone report", "give me a device report", "complete phone checkup", "full checkup", "give me the whole phone report", "run a full check on my phone", "a complete report on my phone", "check everything on my phone", "device report", "do a full phone scan", "full device report", "complete checkup of my phone", "run a full checkup"]),
  E("browser_close", { kind: "browser_close" }, ["close the browser", "close browser tabs", "shut the browser", "close all tabs", "exit the browser", "close my tabs", "quit the browser", "shut all the tabs"]),
];

// ---------------------------------------------------------------- matching
const GENERIC = new Set(["show", "phone", "most", "use", "app", "left", "much"]);
/** Words that point at another time or another subject: the catalogue only answers about the present. */
const OTHER_TIME = new Set(["tomorrow", "yesterday", "tonight", "later", "next", "ago", "earlier", "morning", "evening"]);
/** Generic words count half: "phone" and "show" are in many requests, "health" or "duplicate" say what this one is. */
const weight = (w: string): number => (GENERIC.has(w) ? 0.5 : 1);
const sum = (l: string[]): number => l.reduce((n, w) => n + weight(w), 0);
const dice = (a: string[], b: string[]): { s: number; shared: string[] } => {
  const bs = new Set(b);
  const shared = a.filter((x) => bs.has(x));
  const total = sum(a) + sum(b);
  return { s: total ? (2 * sum(shared)) / total : 0, shared };
};

export const MIN_SCORE = 0.6;
export const MARGIN = 0.1;
export const MAX_WORDS = 8;

function catalogueMatch(words: string[], extra: Extra[]): Understood | null {
  if (!words.length || words.length > MAX_WORDS || words.some((w) => OTHER_TIME.has(w) || /\d/.test(w))) return null;
  const best = new Map<string, { s: number; cmd: Command }>();
  const consider = (id: string, cmd: Command, say: string): void => {
    const { s, shared } = dice(words, meaning(say));
    if (!shared.length || (shared.every((w) => GENERIC.has(w)) && s < 1)) return;
    if (words.length - shared.length > 1) return; // more than one word the phrasing does not have: probably a different request
    if (s > (best.get(id)?.s ?? 0)) best.set(id, { s, cmd });
  };
  for (const e of CATALOGUE) for (const say of e.say) consider(e.id, e.cmd, say);
  for (const x of extra) { const e = CATALOGUE.find((c) => c.id === x.id); if (e) consider(e.id, e.cmd, x.say); }
  const ranked = [...best.entries()].sort((a, b) => b[1].s - a[1].s);
  if (!ranked.length || ranked[0][1].s < MIN_SCORE) return null;
  if (ranked[1] && ranked[0][1].s - ranked[1][1].s < MARGIN) return null;
  return { id: ranked[0][0], cmd: ranked[0][1].cmd, score: ranked[0][1].s };
}

// ---------------------------------------------------------------- details: on/off and percentages
const ON = /\b(?:on|enable|enabled|activate|start|switch on|turn on|light up|use)\b/;
const OFF = /\b(?:off|disable|disabled|deactivate|stop|kill|switch off|turn off|shut)\b/;
const onOff = (t: string): boolean | null => (/\bturn(?:ed)? (?:it )?off|switch(?:ed)? (?:it )?off|\boff\b|disable|deactivate|\bstop\b|\bkill\b/.test(t) ? false : ON.test(t) ? true : null);

function details(input: string): Understood | null {
  const t = String(input ?? "").toLowerCase().replace(/[’`]/g, "'").replace(/[?!.]+$/g, "");
  if (t.split(/\s+/).length > 12) return null;
  const pct = /(\d{1,3})\s*(?:%|percent|per cent)?/.exec(t)?.[1];
  const level = pct !== undefined ? Math.min(100, Number(pct)) : /\b(?:max(?:imum)?|full|highest|all the way)\b/.test(t) ? 100 : /\bhalf\b/.test(t) ? 50 : /\b(?:mute|muted|silent|silence|zero)\b/.test(t) ? 0 : /\b(?:low|lower|quiet|quieter|soft|softer|dim|dimmer|down)\b/.test(t) ? 25 : /\b(?:high|higher|loud|louder|bright|brighter|up)\b/.test(t) ? 80 : null;
  if (/\b(?:flash ?light|torch|flash)\b/.test(t)) {
    const on = onOff(t);
    return on === null ? null : { id: "flashlight", cmd: { kind: "set_flashlight", on }, score: 1 };
  }
  if (/\b(?:do not disturb|don't disturb|dnd|do not disturb mode)\b/.test(t)) {
    const on = onOff(t);
    return on === null ? null : { id: "dnd", cmd: { kind: "set_do_not_disturb", on }, score: 1 };
  }
  if (/\b(?:brightness|screen light|screen bright|dim the screen|brighten)\b/.test(t) || /\b(?:dim|brighten)\b.*\b(?:screen|display)\b/.test(t) || /\b(?:screen|display)\b.*\b(?:dim|bright)/.test(t)) {
    if (level === null) return null;
    return { id: "brightness", cmd: { kind: "set_brightness", percent: Math.max(1, level) }, score: 0.9 };
  }
  if (/\b(?:volume|sound|ringer|ringtone|ring volume|alarm volume|media volume)\b/.test(t) || /\b(?:mute|unmute)\b/.test(t)) {
    if (level === null) return null;
    const stream = /\b(?:ring|ringer|ringtone)\b/.test(t) ? "ring" : /\balarm\b/.test(t) ? "alarm" : "media";
    return { id: "volume", cmd: { kind: "set_volume", stream, percent: /\bunmute\b/.test(t) ? 50 : level }, score: 0.9 };
  }
  return null;
}

/** What the sentence means, or null when not sure. `extra` are phrasings Diablo learned later (own study, corrections, other Diablos). */
export function understand(input: string, extra: Extra[] = [], blocked: string[] = []): Understood | null {
  const raw = String(input ?? "").trim();
  if (!raw || raw.length > 160) return null;
  if (blocked.length && blocked.includes(meaning(raw).join(" "))) return null; // you corrected this reading before: leave it to the AI
  const fixed = numberWords(fixTypos(raw, vocabFor(extra))); // "batery level" and "fifty percent" are read as meant
  if (fixed !== raw && blocked.length && blocked.includes(meaning(fixed).join(" "))) return null;
  return details(fixed) ?? catalogueMatch(meaning(fixed), extra);
}

// ---------------------------------------------------------------- typos
const DETAIL_WORDS = "flashlight torch flash disturb brightness brighten volume mute unmute silent silence ringer ringtone percent maximum highest screen display lower quiet quieter softer dimmer louder higher bright brighter muted enable enabled activate deactivate disabled disable light halfway".split(" ");
const wordsOf = (s: string): string[] => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4);
let baseVocab: Set<string> | null = null;
const withExtras = new WeakMap<Extra[], Set<string>>();
/** Every word Diablo knows from its skills, synonyms and learned phrasings. */
function vocabFor(extra: Extra[]): Set<string> {
  if (!baseVocab) {
    baseVocab = new Set<string>(DETAIL_WORDS);
    for (const e of CATALOGUE) for (const s of e.say) for (const w of wordsOf(s)) baseVocab.add(w);
    for (const w of Object.keys(SYN)) if (w.length >= 4) baseVocab.add(w);
  }
  if (!extra.length) return baseVocab;
  let v = withExtras.get(extra);
  if (!v) { v = new Set(baseVocab); for (const x of extra) for (const w of wordsOf(x.say)) v.add(w); withExtras.set(extra, v); }
  return v;
}

export const SKILL_IDS: string[] = CATALOGUE.map((e) => e.id);
/** A phrasing is plausible for a skill when it shares at least one meaning word with that skill's own example phrasings. */
export function plausible(id: string, say: string): boolean {
  const e = CATALOGUE.find((x) => x.id === id);
  if (!e) return false;
  const m = new Set(meaning(say));
  m.delete("show"); // tell, show, read, check... all become "show": too common to count
  return e.say.some((s) => meaning(s).some((w) => w !== "show" && m.has(w)));
}

// ---------------------------------------------------------------- where each kind runs
/** Kinds the clock-and-calendar code runs (runOffline). Everything else in the catalogue is a phone command (runPhone). */
export const CLOCK_KINDS: ReadonlyArray<string> = ["time", "date", "list_alarms"];
export const isClockKind = (k: string): boolean => CLOCK_KINDS.includes(k);

// ---------------------------------------------------------------- learning more phrasings
export const MAX_EXTRA = 1_000_000;
export const MAX_PER_ID = 1_000_000; // no limit on learned phrasings per skill (pioneering stage)

/** A learned phrasing is safe to keep when it is short, plain words, no numbers, and nothing private. */
export const goodPhrase = (s: string): boolean => typeof s === "string" && s.length >= 4 && s.length <= 80 && /^[A-Za-z' ,?]+$/.test(s) && s.trim().split(/\s+/).length >= 2;

export function addExtras(cur: Extra[], add: Extra[]): Extra[] {
  const out = cur.slice();
  for (const x of add) {
    if (!goodPhrase(x.say) || !SKILL_IDS.includes(x.id)) continue;
    const key = meaning(x.say).join(" ");
    if (!key || out.some((o) => o.id === x.id && meaning(o.say).join(" ") === key)) continue;
    if (out.filter((o) => o.id === x.id).length >= MAX_PER_ID) continue;
    out.push({ id: x.id, say: x.say.trim() });
  }
  return out.slice(-MAX_EXTRA);
}

export const parseExtras = (raw: unknown): Extra[] => (Array.isArray(raw) ? raw.filter((x): x is Extra => !!x && typeof (x as Extra).id === "string" && goodPhrase((x as Extra).say) && SKILL_IDS.includes((x as Extra).id)).slice(-MAX_EXTRA) : []);

const describe = (id: string): string => CATALOGUE.find((e) => e.id === id)!.say[0];

/** Ask a provider for natural, varied ways to ask for some skills. */
export function teachPrompt(ids: string[]): string {
  return [
    "You help a phone assistant understand people. For each request below, write 6 different natural ways a real person might say it out loud or type it (casual, polite, short, long, different words).",
    "Plain words only, no numbers. Reply with JSON only, shaped like {\"<id>\": [\"phrase\", ...]}.",
    ...ids.map((id) => `${id}: "${describe(id)}"`),
  ].join("\n");
}
export function parseTeach(text: string): Extra[] {
  try {
    const j = JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] ?? "") as Record<string, unknown>;
    return Object.entries(j).flatMap(([id, list]) => (Array.isArray(list) && SKILL_IDS.includes(id) ? list.filter((x): x is string => typeof x === "string").slice(0, 8).map((say) => ({ id, say })) : []));
  } catch { return []; }
}
export function verifyPrompt(items: Extra[]): string {
  return ["For each numbered phrase, answer 1 if it asks for the same thing as the request in quotes, otherwise 0. Reply with JSON only: an array of 0 and 1, one per line.", ...items.map((x, i) => `${i + 1}. "${x.say}" — request: "${describe(x.id)}"`)].join("\n");
}
export function parseVerify(text: string, n: number): boolean[] {
  try { const a = JSON.parse(/\[[\s\S]*\]/.exec(text)?.[0] ?? "") as unknown[]; return Array.from({ length: n }, (_, i) => Number(a[i]) === 1); } catch { return Array.from({ length: n }, () => false); }
}
/** Splits taught phrasings into those Diablo already understands (right) and those it missed (wrong). */
export function gradeTaught(items: Extra[], extra: Extra[] = []): { right: Extra[]; wrong: Extra[] } {
  const right: Extra[] = [], wrong: Extra[] = [];
  for (const x of items.filter((i) => goodPhrase(i.say))) (understand(x.say, extra)?.id === x.id ? right : wrong).push(x);
  return { right, wrong };
}


// ---------------------------------------------------------------- fusion: Diablo's own reading next to the AI's
/** Skills whose AI tool has the same name as the command, so what the AI chose can be compared and taught back. */
const BY_TOOL = new Map(CATALOGUE.filter((e) => e.cmd.kind === e.id).map((e) => [e.id, e.id]));
export const MAX_BLOCKED = 1_000_000_000;

export type Verdict = { outcome: "agree" | "learned" | "disagree" | "ai-only"; learn?: Extra; block?: string };

/**
 * The judge. After the AI finished a turn: which of Diablo's skills did the AI use, and what did Diablo itself make of the sentence?
 * Same skill = agree. Diablo missed it = learn the sentence for next time. Diablo read it as another skill = remember that reading
 * as wrong for this sentence. The AI using something Diablo does not cover is not a comparison at all.
 */
export function judge(text: string, executed: Array<{ name: string; ok: boolean }>, extra: Extra[] = [], blocked: string[] = []): Verdict {
  const ai = executed.filter((x) => x.ok && BY_TOOL.has(x.name));
  if (executed.length !== 1 || ai.length !== 1) return { outcome: "ai-only" };
  const id = BY_TOOL.get(ai[0].name)!;
  const mine = understand(text, extra, blocked);
  if (mine?.id === id) return { outcome: "agree" };
  if (mine) return { outcome: "disagree", block: meaning(text).join(" "), learn: goodPhrase(text) ? { id, say: text.trim() } : undefined };
  return goodPhrase(text) && !hasPrivateLook(text) ? { outcome: "learned", learn: { id, say: text.trim() } } : { outcome: "ai-only" };
}

const hasPrivateLook = (s: string): boolean => /\b(?:pin|password|passcode|otp|card|cvv|iban|secret)\b/i.test(s);

/** "No", "not that", "that's wrong": a quick correction right after Diablo acted on its own reading. */
export const isCorrection = (s: string): boolean => {
  const t = String(s ?? "").toLowerCase().replace(/[^a-z' ]+/g, " ").trim();
  return t.split(/\s+/).length <= 8 && /^(?:no|nope|nah|not that|wrong|that is wrong|that's wrong|that is not what i (?:asked|meant|wanted)|that's not what i (?:asked|meant|wanted)|i did not ask for that|i didn't ask for that|not what i asked)\b/.test(t);
};

export const addBlocked = (cur: string[], key: string): string[] => (key && !cur.includes(key) ? [...cur, key] : cur).slice(-MAX_BLOCKED);
export const parseBlocked = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 200).slice(-MAX_BLOCKED) : []);

/** One plain line about how much Diablo managed on its own. Empty until there is something to say. */
export function aloneLine(heard: number, aiSame: number, corrected: number): string {
  const total = heard + aiSame;
  if (total < 5) return "";
  return `I handled ${heard} of ${total} everyday requests by myself, with no AI.${corrected ? ` You corrected me ${corrected} time${corrected === 1 ? "" : "s"}, and I will not repeat those.` : ""}`;
}
