/**
 * Safe voice diagnostics.
 *
 * Records which stage of the voice path succeeded or failed (permission,
 * recording, file read, transcription, validation) with sizes and timings.
 * It never stores audio, transcripts, API keys, or file paths.
 */
export type VoiceStage = "permission" | "record" | "read" | "transcribe" | "validate" | "send" | "conversation" | "speak";

export type VoiceDiagnostic = {
  at: string;
  stage: VoiceStage;
  ok: boolean;
  reason?: string;
  bytes?: number;
  ms?: number;
};

const ring: VoiceDiagnostic[] = [];

export function logVoice(entry: Omit<VoiceDiagnostic, "at">): void {
  const full: VoiceDiagnostic = { at: new Date().toISOString(), ...entry };
  ring.push(full);
  if (ring.length > 30) ring.shift();
  const parts = [`stage=${full.stage}`, `ok=${full.ok}`];
  if (full.reason) parts.push(`reason=${full.reason.slice(0, 200)}`);
  if (full.bytes !== undefined) parts.push(`bytes=${full.bytes}`);
  if (full.ms !== undefined) parts.push(`ms=${full.ms}`);
  console.log(`[voice] ${parts.join(" ")}`);
}

export function recentVoiceDiagnostics(): VoiceDiagnostic[] {
  return [...ring].reverse();
}

export function lastVoiceFailure(): VoiceDiagnostic | undefined {
  return recentVoiceDiagnostics().find((d) => !d.ok);
}

/** Readable message from an unknown thrown value (tRPC errors carry the server's hint). */
export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
