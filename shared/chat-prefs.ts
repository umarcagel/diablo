/** How big the text in the chat is. "medium" is a little larger than the old size, to read more easily. */
export type ChatSize = "small" | "medium" | "large" | "xlarge";
export const CHAT_SIZES: { id: ChatSize; label: string; reply: number; mine: number }[] = [
  { id: "small", label: "Small", reply: 18, mine: 16 },
  { id: "medium", label: "Medium", reply: 20, mine: 17 },
  { id: "large", label: "Large", reply: 22, mine: 19 },
  { id: "xlarge", label: "Extra large", reply: 25, mine: 21 },
];
export const DEFAULT_CHAT_SIZE: ChatSize = "medium";
export const LINE = 1.6;

export const parseChatSize = (v: unknown): ChatSize => (v === "small" || v === "large" || v === "xlarge" || v === "medium" ? v : DEFAULT_CHAT_SIZE);
export const sizeOf = (s: ChatSize) => CHAT_SIZES.find((x) => x.id === s) ?? CHAT_SIZES[1];

/** Splits a reply into paragraphs (blank lines), so they can have breathing space between them. */
export function paragraphs(text: string): string[] {
  const parts = text.split(/\n{2,}/).map((p) => p.replace(/^\n+|\n+$/g, ""));
  return parts.filter((p) => p.trim()).length ? parts.filter((p) => p.trim()) : [text];
}
