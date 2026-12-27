/**
 * Replies the AI provider cut off (it ran out of its output limit, or spent it on hidden thinking): detecting them,
 * asking for the rest, joining the pieces, and telling the person plainly when a reply could not be finished. Pure code.
 */

/** The last few words of a reply, exactly as written (the last one may be a half word). */
export function tailOf(text: string, words = 6): string {
  const t = String(text ?? "").trimEnd();
  const m = t.match(new RegExp(`(?:\\S+\\s+){0,${words - 1}}\\S+$`));
  return m ? m[0] : t.slice(-40);
}

export const continuePrompt = (tail: string): string =>
  `Your last reply was cut off. Carry on from where it stopped: start again with exactly these words: "${tail}" and then go on to finish the answer. Do not repeat anything before those words and do not apologise.`;

/** Joins the first part and its continuation. The continuation should begin with `tail`; if it does not, it is just added after a space. */
export function joinContinuation(first: string, more: string, tail: string): string {
  const a = String(first ?? "").trimEnd();
  const b = String(more ?? "").trim();
  if (!b) return a;
  if (tail && a.endsWith(tail) && b.toLowerCase().startsWith(tail.toLowerCase())) return `${a.slice(0, a.length - tail.length).trimEnd()} ${b}`.trim();
  return `${a} ${b}`.trim();
}

export const CUT_NOTE = "\n\n(This answer was cut off by the AI provider before it finished. Say \"continue\" and I will carry on.)";

/** "you give incomplete answers", "your reply stopped halfway": a report that replies are being cut off. */
export function isCutOffComplaint(text: string): boolean {
  const t = String(text ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  if (t.length < 8 || t.length > 140) return false;
  return /\b(incomplete|unfinished|cut off|cuts off|cut short|stops halfway|stopped halfway|stops midway|stops mid|not finish|didnt finish|doesnt finish|never finish|half answer|half finished|half an answer|stops in the middle|stopped in the middle|ends abruptly|ending abruptly)\b/.test(t) && /\b(answer|answers|response|responses|reply|replies|you|it|diablo)\b/.test(t);
}

export const cutOffReply = (): string =>
  "You are right, and that was my fault: some of my answers were being cut off before they finished. I have fixed it. When an answer is cut off now, I ask the AI for the rest and join it, and if that is not possible I tell you. For an answer that is already cut off, say \"continue\".";
