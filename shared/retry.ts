/** Small pure helpers for voice text and retried questions. Unit tested. */
export const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Adds newly heard words to the end of what is already in the message box. */
export function appendTranscript(draft: string, heard: string): string {
  const h = heard.trim();
  if (!h) return draft;
  const d = draft.trimEnd();
  return d ? `${d} ${h}` : h;
}

/** A retried question is answered under the message that is already in the chat, so it is not shown twice. */
export function earlierUserMessage<T extends { role: string; text: string }>(messages: readonly T[], text: string): T | undefined {
  const q = norm(text);
  if (!q) return undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "user" && norm(m.text) === q) return m;
  }
  return undefined;
}

/** The chat history sent to the AI: the earlier message is already in it, so it is not added a second time. */
export function historyFor<T extends { id: string }>(messages: readonly T[], current: T): T[] {
  return messages.some((m) => m.id === current.id) ? [...messages] : [...messages, current];
}
