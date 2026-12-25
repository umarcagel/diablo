// One list of everything Diablo can do, on the phone, on the PC, and between them. The same file feeds the AI's instructions and the
// "what can you do" answers of both apps. A feature that is not listed here does not exist for the AI: add it in desktop/src/features.json.
import data from "../desktop/src/features.json";

export type Feature = { id: string; on: "phone" | "pc" | "link"; title: string; says: string; covers: string[]; long?: boolean; try?: string[] };
export const FEATURES: readonly Feature[] = data as Feature[];

const short = (s: string, long = false) => {
  const first = (s.split(/(?<=[.!?])\s/)[0] ?? s).replace(/[.]$/, "");
  const cap = long ? 230 : 100; // the AI text has a hard limit of 10 lines, so each feature gets a short line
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
