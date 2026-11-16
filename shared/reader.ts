/**
 * Read aloud: pure helpers. The text is cleaned on the phone and spoken by the phone's own
 * voice; none of it goes to an AI. Web and PDF text is data to be read, never instructions.
 */
export function simpleHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function docId(kind: string, key: string): string {
  return `${kind}-${simpleHash(key)}`;
}

/** https only, no addresses that point at the phone's own network. */
export function safeArticleUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || !h.includes(".")) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return null;
  if (h.startsWith("[") || h.includes(":")) return null;
  return u.toString();
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " ";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Spoken text: web addresses and stray symbols read badly aloud. */
export function cleanForSpeech(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, " link ")
    .replace(/\bwww\.\S+/gi, " link ")
    .replace(/[​-‏⁠﻿]/g, "")
    .replace(/[*_#`~|^<>{}[\]\\]+/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type Article = { title: string; text: string };

const DROP = ["script", "style", "noscript", "template", "svg", "iframe", "form", "nav", "header", "footer", "aside", "button", "select", "figure"];

/** The main readable text of a web page: article/main when present, headings and paragraphs only. */
export function htmlToArticle(html: string): Article {
  let h = html.slice(0, 3_000_000);
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(h);
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(h);
  const title = decodeEntities(((h1?.[1] ?? titleMatch?.[1]) ?? "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 140) || "Web article";
  h = h.replace(/<!--[\s\S]*?-->/g, " ");
  for (const tag of DROP) h = h.replace(new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}>`, "gi"), " ");
  const pick = (tag: string) => {
    const all = [...h.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "gi"))].map((m) => m[1]);
    return all.sort((a, b) => b.length - a.length)[0];
  };
  const body = pick("article") ?? pick("main") ?? pick("body") ?? h;
  const blocks = body
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|li|h[1-6]|tr|blockquote|pre|ul|ol)>/gi, "\n\n")
    .replace(/<(h[1-6])\b[^>]*>/gi, "\n\n")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ");
  const lines = decodeEntities(blocks)
    .split(/\n+/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0)
    // menus and share buttons: very short lines with no sentence punctuation
    .filter((l) => l.length > 40 || /[.!?:]$/.test(l) || /^•/.test(l) || l.split(" ").length >= 4);
  const text = lines.join("\n\n");
  return { title, text: cleanForSpeech(text) };
}

export type ReaderCmd = "pause" | "resume" | "stop" | "back" | "forward" | "faster" | "slower" | "where";

/**
 * Short spoken commands that control reading without asking an AI. Only whole short phrases count,
 * so ordinary sentences are never taken for commands. When nothing is being read, only "continue reading" is accepted.
 */
export function parseReaderCommand(transcript: string, reading: boolean): ReaderCmd | null {
  const t = transcript
    .toLowerCase()
    .replace(/[.!?,;:"“”]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^(hey |ok |okay )?diablo /, "")
    .replace(/ please$/, "")
    .trim();
  if (/^(continue|resume|carry on|keep going with) (the )?(reading|article|book|pdf)$|^(continue|resume) (where i left off|where we left off)$|^keep reading$/.test(t)) return "resume";
  if (!reading) return null;
  if (/^(pause|hold on|wait)( reading)?$|^pause( the)? (reading|article|book)$/.test(t)) return "pause";
  if (/^(stop|end|cancel|quit) (reading|the reading|read aloud)$|^stop$/.test(t)) return "stop";
  if (/^(go back|back|previous|rewind|repeat that|say that again)$|^go back a (bit|little|paragraph)$/.test(t)) return "back";
  if (/^(skip|next|forward|skip ahead|skip this|go forward)$|^skip (this )?(paragraph|part)$/.test(t)) return "forward";
  if (/^(read )?(faster|speed up|a bit faster|a little faster)$/.test(t)) return "faster";
  if (/^(read )?(slower|slow down|a bit slower|a little slower)$/.test(t)) return "slower";
  if (/^where (am i|are we|was i)$|^how much (is )?left$/.test(t)) return "where";
  return null;
}

export type ReaderStatus = { state: "idle" | "playing" | "paused"; docId: string; title: string; chunk: number; total: number; rate: number };

export function parseStatus(raw: string): ReaderStatus {
  try {
    const o = JSON.parse(raw) as Partial<ReaderStatus>;
    return {
      state: o.state === "playing" || o.state === "paused" ? o.state : "idle",
      docId: String(o.docId ?? ""),
      title: String(o.title ?? ""),
      chunk: Number(o.chunk) || 0,
      total: Number(o.total) || 0,
      rate: Number(o.rate) || 1,
    };
  } catch {
    return { state: "idle", docId: "", title: "", chunk: 0, total: 0, rate: 1 };
  }
}

export function describeStatus(s: ReaderStatus): string {
  if (s.state === "idle" || !s.total) return "I'm not reading anything right now.";
  const pct = Math.min(100, Math.round((s.chunk * 100) / s.total));
  return `${s.state === "playing" ? "Reading" : "Paused on"} “${s.title}”, ${pct}% through.`;
}

export type LibraryEntry = { id: string; title: string; chunk: number; total: number; updatedAt: number };
export function parseLibrary(raw: string): LibraryEntry[] {
  try {
    const a = JSON.parse(raw);
    if (!Array.isArray(a)) return [];
    return a
      .filter((x) => x && typeof x.id === "string")
      .map((x) => ({ id: String(x.id), title: String(x.title ?? "Untitled"), chunk: Number(x.chunk) || 0, total: Number(x.total) || 0, updatedAt: Number(x.updatedAt) || 0 }));
  } catch {
    return [];
  }
}
