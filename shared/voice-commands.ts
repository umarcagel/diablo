/**
 * Local voice commands (Phase 4: stop, interrupt, repeat, continue).
 *
 * Only short, whole-utterance commands are intercepted. Anything longer is a
 * normal request and goes to the agent, so "stop the timer and tell me a joke"
 * is never mistaken for a command.
 */

export type VoiceCommand = "stop" | "repeat" | "none";

const STOP = new Set([
  "stop",
  "stop it",
  "stop talking",
  "be quiet",
  "quiet",
  "cancel",
  "shut up",
  "that's enough",
  "thats enough",
]);

const REPEAT = new Set([
  "repeat",
  "repeat that",
  "say that again",
  "say again",
  "say it again",
  "again",
  "what was that",
  "come again",
]);

export function parseVoiceCommand(transcript: string): VoiceCommand {
  const cleaned = transcript
    .toLowerCase()
    .replace(/[.!?,;:"“”]/g, "")
    .replace(/^(hey |ok |okay )?diablo\s+/, "")
    .replace(/\s+please$/, "")
    .trim();
  if (STOP.has(cleaned)) return "stop";
  if (REPEAT.has(cleaned)) return "repeat";
  return "none";
}

/**
 * Split a long reply into speakable chunks at sentence boundaries so that
 * playback starts quickly and never exceeds the text-to-speech engine limit.
 */
export function chunkForSpeech(text: string, maxChars = 700): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const sentences = clean.match(/[^.!?\n]+[.!?]*\s*/g) ?? [clean];
  const chunks: string[] = [];
  let current = "";
  for (const raw of sentences) {
    let sentence = raw;
    while (sentence.length > maxChars) {
      // A single enormous "sentence": split on the last space before the limit.
      const cut = sentence.lastIndexOf(" ", maxChars);
      const at = cut > 0 ? cut : maxChars;
      if (current) {
        chunks.push(current.trim());
        current = "";
      }
      chunks.push(sentence.slice(0, at).trim());
      sentence = sentence.slice(at);
    }
    if ((current + sentence).length > maxChars) {
      if (current) chunks.push(current.trim());
      current = sentence;
    } else {
      current += sentence;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.filter(Boolean);
}
