import { toMarkdown } from "./notes-export";

export type ShareFormat = "txt" | "md";
export type SharePart = { title: string; text: string; tags?: string[] };

const RULE = "-".repeat(24);

/** One text file holding one or many notes, easy to hand to an AI. */
export function shareBody(parts: SharePart[], fmt: ShareFormat): string {
  const one = (p: SharePart): string => {
    const title = p.title.trim() || "Untitled";
    const tags = p.tags?.length ? `   [${p.tags.join(", ")}]` : "";
    return fmt === "md" ? `# ${title}\n${p.tags?.length ? `\nTags: ${p.tags.join(", ")}\n` : ""}\n${toMarkdown(p.text)}` : `${title}${tags}\n${RULE}\n${p.text}`;
  };
  return parts.map(one).join(fmt === "md" ? "\n\n---\n\n" : "\n\n");
}

export function shareName(parts: SharePart[], fmt: ShareFormat, now = new Date()): string {
  const base = parts.length === 1 ? (parts[0].title.trim() || "note").replace(/[\\/:*?"<>|\n\r]+/g, " ").trim().slice(0, 40) || "note" : `diablo-${parts.length}-notes`;
  return `${base}-${now.toISOString().slice(0, 10)}.${fmt}`;
}
