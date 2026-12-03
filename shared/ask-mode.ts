/** How Diablo handles ONE question. It goes back to Auto after the question is sent. */
import type { ProviderId } from "./providers";

export type AskMode = "auto" | "quick" | "deep" | "private";

export const ASK_MODES: { id: AskMode; label: string; hint: string; icon: string }[] = [
  { id: "auto", label: "Auto", hint: "Diablo decides. Best for most questions.", icon: "auto-awesome" },
  { id: "quick", label: "Quick", hint: "Fast answer from the fastest AI you have, few steps.", icon: "bolt" },
  { id: "deep", label: "Thorough", hint: "More steps and the strongest AI you have, for bigger jobs.", icon: "psychology" },
  { id: "private", label: "Private", hint: "Sends only this question. No memories, notes, files or earlier chat. It still goes to your AI provider.", icon: "lock" },
];

export const isAskMode = (v: unknown): v is AskMode => ASK_MODES.some((m) => m.id === v);

/** Model calls allowed for this question, given the Effort setting. */
export function modeSteps(mode: AskMode, base: number): number {
  if (mode === "quick") return Math.min(base, 6);
  if (mode === "deep") return Math.max(base, 30);
  if (mode === "private") return 2;
  return base;
}

/** The AI to try first. Falls back to the one chosen in settings when the preferred one has no key. */
export function modeProvider(mode: AskMode, configured: readonly ProviderId[], fallback: ProviderId): ProviderId {
  const pick = (...ids: ProviderId[]) => ids.find((id) => configured.includes(id)) ?? fallback;
  if (mode === "quick") return pick("groq", "gemini");
  if (mode === "deep") return pick("gemini", "openrouter", "mistral");
  return fallback;
}
