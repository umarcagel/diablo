// One list of everything Diablo can do, on the phone, on the PC, and between them. The same file feeds the AI's instructions and the
// "what can you do" answers of both apps. A feature that is not listed here does not exist for the AI: add it in desktop/src/features.json.
import data from "../desktop/src/features.json";

export type Feature = { id: string; on: "phone" | "pc" | "link"; title: string; says: string; covers: string[]; long?: boolean; try?: string[] };
export const FEATURES: readonly Feature[] = data as Feature[];

const short = (s: string, long = false) => {
  const first = (s.split(/(?<=[.!?])\s/)[0] ?? s).replace(/[.]$/, "");
  const cap = long ? 230 : 78; // the AI text has a hard limit of 10 lines, so each feature gets a short line
  if (first.length <= cap) return first;
  const cut = first.slice(0, cap); return cut.slice(0, Math.max(cut.lastIndexOf(" "), 40)) + "...";
};
const line = (f: Feature) => `${f.title}: ${short(f.says, f.long)}`;

/** Packs short "Title: what it does" pieces into lines that stay under a size limit. */
function pack(head: string, items: string[], max = 960): string[] {
  const out: string[] = [];
  let cur = head;
  for (const it of items) {
    if ((cur + it).length > max && cur !== head) { out.push(cur.trim()); cur = head + " (continued) "; }
    cur += it + "; ";
  }
  out.push(cur.trim());
  return out;
}

/** What the AI is told about Diablo itself, so it never says it cannot do something Diablo can do. */
export function aboutLines(opts: { here: "phone" | "pc"; paired: boolean }): string[] {
  const mine = FEATURES.filter((f) => f.on === opts.here).map(line);
  const other = FEATURES.filter((f) => f.on === (opts.here === "phone" ? "pc" : "phone")).map(line);
  const link = FEATURES.filter((f) => f.on === "link").map(line);
  const state = opts.paired ? "A device is paired right now." : "No device is paired right now: say they can pair one in Devices (phone) or Add a phone (PC).";
  const lines = [
    "ABOUT DIABLO. Diablo is one system: an Android app and a Windows PC app that work together when paired (Menu, Devices). When the user asks what you or Diablo can do, answer from this list. Never say you cannot do something this list says Diablo can do. Only claim to have done something if a tool really did it. Never report the result of a test, check or self-test yourself: only the real self-test (the user says \"self-test\") produces results, so if asked to test or check things, tell the user to say \"self-test\" and never make a result up. "+state,
    ...pack(opts.here === "phone" ? "On this phone: " : "On this PC: ", mine),
    ...pack("Between devices: ", link),
    ...pack(opts.here === "phone" ? "On the Windows PC app (the user does these there, or in its chat, unless a tool above reaches it): " : "On the phone app (the user does these on the phone; you can reach it only with the powers listed): ", other),
  ];
  return lines.map((l) => l.slice(0, 1000)).slice(0, 10);
}

/** The plain "what can you do" answer for the phone, built from the list. */
export function whatCanYouDo(here: "phone" | "pc"): string {
  const part = (on: Feature["on"]) => FEATURES.filter((f) => f.on === on).map((f) => `• ${line(f)}`).join("\n");
  return `Here is what Diablo can do.\n\nOn ${here === "phone" ? "this phone" : "this PC"}:\n${part(here)}\n\nBetween your devices:\n${part("link")}\n\nOn your ${here === "phone" ? "Windows PC" : "phone"}:\n${part(here === "phone" ? "pc" : "phone")}`;
}

/* ---------- Only the skills a question needs ---------- */
import { score, tokenSet } from "./relevance";

const CATEGORIES: readonly [string, RegExp][] = [
  ["Notes and tasks", /\b(note|task|remind|list|dictat|shopping|private)\w*/i],
  ["Alarms and time", /\b(alarm|timer|quiet|night shift|routine|briefing)\w*/i],
  ["Files and media", /\b(file|folder|pdf|video|music|zip|gallery|drive|picture|photo|download|document)\w*/i],
  ["Devices and PC", /\b(pc|device|pair|wi-fi|clipboard|share|remote|mouse|keyboard|window|phones?)\b/i],
  ["Brain and learning", /\b(learn|lesson|correction|skill|habit|score|think|memory|knowledge|test|self|builder|recipe|idea|opinion|claude|brain|engine|creator|know)\w*/i],
  ["Data and safety", /\b(backup|data|log|summary|report|storage|security|lock|password|protect|activity)\w*/i],
  ["Web and answers", /\b(web|search|browser|weather|wikipedia|define|read aloud|help|answer)\w*/i],
  ["Voice and settings", /\b(voice|speak|display|provider|offline|about|settings?)\w*/i],
];
export const categoryOf = (f: Feature): string => {
  const text = `${f.title} ${f.covers.join(" ")}`;
  for (const [name, re] of CATEGORIES) if (re.test(text)) return name;
  return "Other";
};

const BROAD = /\b(what can you do|what (do|can) you (know|offer)|your (skills|features|abilities|capabilities|powers)|list (of )?(all )?(your |the )?(skills|features|abilities)|everything you can|what are you capable)\b/i;

/** The features that fit a question best, best first, with their scores. */
export function rankFeatures(text: string, list: readonly Feature[] = FEATURES): { f: Feature; s: number }[] {
  const q = tokenSet(text);
  return list
    .map((f) => ({
      f,
      s: score(q, [
        { text: f.title, weight: 4 },
        { text: (f.try ?? []).join(" "), weight: 4 },
        { text: f.covers.map((c) => c.replace(/^(skill|menu):/, "")).join(" "), weight: 3 },
        { text: f.says, weight: 1 },
        { text: categoryOf(f), weight: 1 },
      ]),
    }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s);
}

const where = (f: Feature, here: "phone" | "pc") => (f.on === "link" ? "between devices" : f.on === here ? `on this ${here}` : f.on === "pc" ? "on the PC" : "on the phone");

/**
 * What the AI is told about Diablo for ONE question: the few features that fit it, in full, plus a short index of every area.
 * When the question is broad ("what can you do") or nothing fits well, it falls back to the whole compact list, so the AI never wrongly says it cannot do something.
 */
export function aboutLinesFor(opts: { here: "phone" | "pc"; paired: boolean; text: string }): string[] {
  const whole = aboutLines(opts);
  if (BROAD.test(opts.text)) return whole;
  const ranked = rankFeatures(opts.text);
  if (!ranked.length || ranked[0].s < 4) return whole;
  const cut = Math.max(2, ranked[0].s * 0.4);
  const best = ranked.filter((x) => x.s >= cut).slice(0, 8).map((x) => x.f);
  const counts = new Map<string, number>();
  for (const f of FEATURES) counts.set(categoryOf(f), (counts.get(categoryOf(f)) ?? 0) + 1);
  const index = `Areas Diablo covers (${FEATURES.length} features): ${[...counts].map(([c, n]) => `${c} (${n})`).join(", ")}. Only the features that fit this question are listed in full below. If the user asks about anything else, do not say Diablo cannot: tell them to ask "what can you do" for the full list.`;
  const items = best.map((f) => `${f.title} (${where(f, opts.here)}): ${f.says.replace(/\s+/g, " ").trim()}${f.try?.length ? ` Say, for example: "${f.try[0]}".` : ""}`);
  const out = [whole[0], index, ...pack("Features that fit this question: ", items, 960).slice(0, 7)];
  return out.map((l) => l.slice(0, 1000)).slice(0, 10);
}
