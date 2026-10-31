/**
 * Voice transcription helper using internal Speech-to-Text service
 *
 * Frontend implementation guide:
 * 1. Capture audio using MediaRecorder API
 * 2. Upload audio to storage (e.g., S3) to get URL
 * 3. Call transcription with the URL
 *
 * Example usage:
 * ```tsx
 * // Frontend component
 * const transcribeMutation = trpc.voice.transcribe.useMutation({
 *   onSuccess: (data) => {
 *     console.log({ // Non-sensitive completion metrics
 *       characters: data.text.length,
 *       segments: data.segments.length,
 *       languageDetected: Boolean(data.language),
 *     });
 *   }
 * });
 *
 * // After uploading audio to storage
 * transcribeMutation.mutate({
 *   audioUrl: uploadedAudioUrl,
 *   language: 'en', // optional
 *   prompt: 'Transcribe the meeting' // optional
 * });
 * ```
 */
import { ENV } from "./env";

export type TranscribeOptions = {
  audioUrl: string; // URL to the audio file (e.g., S3 URL)
  language?: string; // Optional: specify language code (e.g., "en", "es", "zh")
  prompt?: string; // Optional: custom prompt for the transcription
};

// Native Whisper API segment format
export type WhisperSegment = {
  id: number;
  seek: number;
  start: number;
  end: number;
  text: string;
  tokens: number[];
  temperature: number;
  avg_logprob: number;
  compression_ratio: number;
  no_speech_prob: number;
};

// Native Whisper API response format
export type WhisperResponse = {
  task: "transcribe";
  language: string;
  duration: number;
  text: string;
  segments: WhisperSegment[];
};

export type TranscriptionResponse = WhisperResponse; // Return native Whisper API response directly

export type TranscriptionError = {
  error: string;
  code:
    | "FILE_TOO_LARGE"
    | "INVALID_FORMAT"
    | "TRANSCRIPTION_FAILED"
    | "UPLOAD_FAILED"
    | "SERVICE_ERROR";
  details?: string;
};

/**
 * Transcribe audio to text using the internal Speech-to-Text service
 *
 * @param options - Audio data and metadata
 * @returns Transcription result or error
 */
export async function transcribeAudio(
  options: TranscribeOptions,
): Promise<TranscriptionResponse | TranscriptionError> {
  try {
    // Step 1: Validate environment configuration
    if (!ENV.forgeApiUrl) {
      return {
        error: "Voice transcription service is not configured",
        code: "SERVICE_ERROR",
        details: "BUILT_IN_FORGE_API_URL is not set",
      };
    }
    if (!ENV.forgeApiKey) {
      return {
        error: "Voice transcription service authentication is missing",
        code: "SERVICE_ERROR",
        details: "BUILT_IN_FORGE_API_KEY is not set",
      };
    }

    // Step 2: Download audio from URL
    let audioBuffer: Buffer;
    let mimeType: string;
    try {
      const response = await fetch(options.audioUrl);
      if (!response.ok) {
        return {
          error: "Failed to download audio file",
          code: "INVALID_FORMAT",
          details: `HTTP ${response.status}: ${response.statusText}`,
        };
      }

      audioBuffer = Buffer.from(await response.arrayBuffer());
      mimeType = response.headers.get("content-type") || "audio/mpeg";

      // Check file size (16MB limit)
      const sizeMB = audioBuffer.length / (1024 * 1024);
      if (sizeMB > 16) {
        return {
          error: "Audio file exceeds maximum size limit",
          code: "FILE_TOO_LARGE",
          details: `File size is ${sizeMB.toFixed(2)}MB, maximum allowed is 16MB`,
        };
      }
    } catch (error) {
      return {
        error: "Failed to fetch audio file",
        code: "SERVICE_ERROR",
        details: error instanceof Error ? error.message : "Unknown error",
      };
    }

    // Step 3: Create FormData for multipart upload to Whisper API
    const formData = new FormData();

    // Create a Blob from the buffer and append to form
    const filename = `audio.${getFileExtension(mimeType)}`;
    const audioBlob = new Blob([new Uint8Array(audioBuffer)], {
      type: mimeType,
    });
    formData.append("file", audioBlob, filename);

    formData.append("model", "whisper-1");
    formData.append("response_format", "verbose_json");

    // Add prompt - use custom prompt if provided, otherwise generate based on language
    const prompt =
      options.prompt ||
      (options.language
        ? `Transcribe the user's voice to text, the user's working language is ${getLanguageName(options.language)}`
        : "Transcribe the user's voice to text");
    formData.append("prompt", prompt);

    // Step 4: Call the transcription service
    const baseUrl = ENV.forgeApiUrl.endsWith("/")
      ? ENV.forgeApiUrl
      : `${ENV.forgeApiUrl}/`;

    const fullUrl = new URL("v1/audio/transcriptions", baseUrl).toString();

    const response = await fetch(fullUrl, {
      method: "POST",
      headers: {
        authorization: `Bearer ${ENV.forgeApiKey}`,
        "Accept-Encoding": "identity",
      },
      body: formData,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      return {
        error: "Transcription service request failed",
        code: "TRANSCRIPTION_FAILED",
        details: `${response.status} ${response.statusText}${errorText ? `: ${errorText}` : ""}`,
      };
    }

    // Step 5: Parse and return the transcription result
    const whisperResponse = (await response.json()) as WhisperResponse;

    // Validate response structure
    if (!whisperResponse.text || typeof whisperResponse.text !== "string") {
      return {
        error: "Invalid transcription response",
        code: "SERVICE_ERROR",
        details: "Transcription service returned an invalid response format",
      };
    }

    return whisperResponse; // Return native Whisper API response directly
  } catch (error) {
    // Handle unexpected errors
    return {
      error: "Voice transcription failed",
      code: "SERVICE_ERROR",
      details:
        error instanceof Error ? error.message : "An unexpected error occurred",
    };
  }
}

export type TranscribeDataOptions = {
  audioBase64: string;
  mimeType?: string;
  language?: string;
  prompt?: string;
};

/** One provider attempt, kept so failures can be explained without leaking secrets. */
export type TranscriptionAttempt = {
  provider: "openrouter" | "forge";
  ok: boolean;
  /** Safe, short reason such as "HTTP 401" or "not configured". Never contains keys or audio. */
  reason?: string;
};

export type TranscribeDataSuccess = {
  text: string;
  language?: string;
  duration?: number;
  provider: TranscriptionAttempt["provider"];
  attempts: TranscriptionAttempt[];
};

export type TranscribeDataFailure = {
  error: string;
  code:
    | "EMPTY_AUDIO"
    | "AUDIO_TOO_SHORT"
    | "FILE_TOO_LARGE"
    | "NOT_CONFIGURED"
    | "TRANSCRIPTION_FAILED"
    | "NO_SPEECH";
  /** What the user can do about it. */
  hint: string;
  attempts: TranscriptionAttempt[];
};

/** Below this the clip cannot contain speech (a header-only m4a is ~1 KB). */
const MIN_AUDIO_BYTES = 2_000;
const MAX_AUDIO_BYTES = 16 * 1024 * 1024;

/** Map a MIME type to the short format name OpenRouter expects. */
export function openRouterAudioFormat(mimeType: string): string {
  const m = mimeType.toLowerCase();
  if (m.includes("mp4") || m.includes("m4a")) return "m4a";
  if (m.includes("aac")) return "aac";
  if (m.includes("mpeg") || m.includes("mp3")) return "mp3";
  if (m.includes("wav") || m.includes("wave")) return "wav";
  if (m.includes("ogg")) return "ogg";
  if (m.includes("flac")) return "flac";
  if (m.includes("webm")) return "webm";
  return "m4a";
}

async function transcribeWithOpenRouter(
  base64: string,
  mimeType: string,
  language: string | undefined,
  fetchImpl: typeof fetch,
): Promise<{ ok: true; text: string; language?: string; duration?: number } | { ok: false; reason: string }> {
  if (!ENV.openRouterApiKey) return { ok: false, reason: "not configured (OPENROUTER_API_KEY missing)" };
  try {
    const response = await fetchImpl("https://openrouter.ai/api/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ENV.openRouterApiKey}`,
        "Content-Type": "application/json",
        "X-Title": "Diablo",
      },
      body: JSON.stringify({
        model: ENV.openRouterSttModel,
        input_audio: { data: base64, format: openRouterAudioFormat(mimeType) },
        ...(language ? { language } : {}),
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) {
      // Read the provider's message but keep only a short, key-free excerpt.
      const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
      const detail = body?.error?.message ? `: ${String(body.error.message).slice(0, 160)}` : "";
      return { ok: false, reason: `HTTP ${response.status}${detail}` };
    }
    const result = (await response.json().catch(() => null)) as { text?: unknown } | null;
    if (!result || typeof result.text !== "string") {
      return { ok: false, reason: "unexpected response format" };
    }
    return { ok: true, text: result.text, language };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return { ok: false, reason: name === "TimeoutError" || name === "AbortError" ? "timed out" : "network error" };
  }
}

async function transcribeWithForge(
  audioBuffer: Buffer,
  mimeType: string,
  language: string | undefined,
  prompt: string | undefined,
  fetchImpl: typeof fetch,
): Promise<{ ok: true; text: string; language?: string; duration?: number } | { ok: false; reason: string }> {
  if (!ENV.forgeApiUrl || !ENV.forgeApiKey) {
    return { ok: false, reason: "not configured (BUILT_IN_FORGE_API_URL / KEY missing)" };
  }
  try {
    const formData = new FormData();
    formData.append(
      "file",
      new Blob([new Uint8Array(audioBuffer)], { type: mimeType }),
      `diablo.${getFileExtension(mimeType)}`,
    );
    formData.append("model", "whisper-1");
    formData.append("response_format", "verbose_json");
    formData.append(
      "prompt",
      prompt ||
        (language
          ? `Transcribe the user's voice to text, the user's working language is ${getLanguageName(language)}`
          : "Transcribe the user's voice to text"),
    );
    const baseUrl = ENV.forgeApiUrl.endsWith("/") ? ENV.forgeApiUrl : `${ENV.forgeApiUrl}/`;
    const response = await fetchImpl(new URL("v1/audio/transcriptions", baseUrl), {
      method: "POST",
      headers: { authorization: `Bearer ${ENV.forgeApiKey}`, "Accept-Encoding": "identity" },
      body: formData,
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) return { ok: false, reason: `HTTP ${response.status}` };
    const result = (await response.json().catch(() => null)) as Partial<WhisperResponse> | null;
    if (!result || typeof result.text !== "string") return { ok: false, reason: "unexpected response format" };
    return { ok: true, text: result.text, language: result.language, duration: result.duration };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return { ok: false, reason: name === "TimeoutError" || name === "AbortError" ? "timed out" : "network error" };
  }
}

/** Which transcription providers are configured (booleans only, never secrets). */
export function transcriptionStatus() {
  return {
    openrouter: Boolean(ENV.openRouterApiKey),
    forge: Boolean(ENV.forgeApiUrl && ENV.forgeApiKey),
    model: ENV.openRouterSttModel,
  };
}

/**
 * Transcribe a recording read on the phone.
 *
 * Provider order: OpenRouter (the key Diablo already uses for chat), then the
 * built-in Forge service. The first non-empty transcript wins. If nothing
 * works, the failure explains each attempt so the app can show an actionable
 * message. An empty or whitespace transcript is reported as NO_SPEECH and is
 * never passed on as a command.
 */
export async function transcribeAudioData(
  options: TranscribeDataOptions,
  fetchImpl: typeof fetch = fetch,
): Promise<TranscribeDataSuccess | TranscribeDataFailure> {
  const attempts: TranscriptionAttempt[] = [];
  const audioBuffer = Buffer.from(options.audioBase64, "base64");

  if (!audioBuffer.length) {
    return {
      error: "The recording was empty.",
      code: "EMPTY_AUDIO",
      hint: "Hold on for a moment after tapping the microphone, then tap again to stop.",
      attempts,
    };
  }
  if (audioBuffer.length < MIN_AUDIO_BYTES) {
    return {
      error: "The recording was too short to contain speech.",
      code: "AUDIO_TOO_SHORT",
      hint: "Speak for at least a second before stopping.",
      attempts,
    };
  }
  if (audioBuffer.length > MAX_AUDIO_BYTES) {
    return {
      error: "The recording is too large to transcribe.",
      code: "FILE_TOO_LARGE",
      hint: "Keep voice messages under a minute.",
      attempts,
    };
  }

  const mimeType = options.mimeType || "audio/m4a";
  const language = options.language;
  let heardNothing = false;

  const order: Array<TranscriptionAttempt["provider"]> = ["openrouter", "forge"];
  for (const provider of order) {
    const outcome =
      provider === "openrouter"
        ? await transcribeWithOpenRouter(options.audioBase64, mimeType, language, fetchImpl)
        : await transcribeWithForge(audioBuffer, mimeType, language, options.prompt, fetchImpl);
    if (outcome.ok) {
      const text = outcome.text.trim();
      if (!text) {
        heardNothing = true;
        attempts.push({ provider, ok: true, reason: "no speech detected" });
        break; // A provider heard the clip and found no words; do not guess with another.
      }
      attempts.push({ provider, ok: true });
      return { text, language: outcome.language, duration: outcome.duration, provider, attempts };
    }
    attempts.push({ provider, ok: false, reason: outcome.reason });
  }

  if (heardNothing) {
    return {
      error: "No words were detected in that recording.",
      code: "NO_SPEECH",
      hint: "Try again closer to the microphone, or type your message.",
      attempts,
    };
  }

  const nothingConfigured = attempts.every((a) => a.reason?.startsWith("not configured"));
  if (nothingConfigured) {
    return {
      error: "Voice transcription is not set up on the Diablo backend.",
      code: "NOT_CONFIGURED",
      hint: "Set OPENROUTER_API_KEY on the backend (transcription uses the same key as chat), then restart it.",
      attempts,
    };
  }
  const authFailure = attempts.some((a) => /HTTP 40[13]/.test(a.reason ?? ""));
  return {
    error: "The transcription service did not return a transcript.",
    code: "TRANSCRIPTION_FAILED",
    hint: authFailure
      ? "The provider rejected the API key. Check OPENROUTER_API_KEY on the backend."
      : "Check the connection and try again. Your recording is kept so you can retry.",
    attempts,
  };
}

/**
 * Helper function to get file extension from MIME type
 */
function getFileExtension(mimeType: string): string {
  const mimeToExt: Record<string, string> = {
    "audio/webm": "webm",
    "audio/mp3": "mp3",
    "audio/mpeg": "mp3",
    "audio/wav": "wav",
    "audio/wave": "wav",
    "audio/ogg": "ogg",
    "audio/m4a": "m4a",
    "audio/mp4": "m4a",
  };

  return mimeToExt[mimeType] || "audio";
}

/**
 * Helper function to get full language name from ISO code
 */
function getLanguageName(langCode: string): string {
  const langMap: Record<string, string> = {
    en: "English",
    es: "Spanish",
    fr: "French",
    de: "German",
    it: "Italian",
    pt: "Portuguese",
    ru: "Russian",
    ja: "Japanese",
    ko: "Korean",
    zh: "Chinese",
    ar: "Arabic",
    hi: "Hindi",
    nl: "Dutch",
    pl: "Polish",
    tr: "Turkish",
    sv: "Swedish",
    da: "Danish",
    no: "Norwegian",
    fi: "Finnish",
  };

  return langMap[langCode] || langCode;
}

/**
 * Example tRPC procedure implementation:
 *
 * ```ts
 * // In server/routers.ts
 * import { transcribeAudio } from "./_core/voiceTranscription";
 *
 * export const voiceRouter = router({
 *   transcribe: protectedProcedure
 *     .input(z.object({
 *       audioUrl: z.string(),
 *       language: z.string().optional(),
 *       prompt: z.string().optional(),
 *     }))
 *     .mutation(async ({ input, ctx }) => {
 *       const result = await transcribeAudio(input);
 *
 *       // Check if it's an error
 *       if ('error' in result) {
 *         throw new TRPCError({
 *           code: 'BAD_REQUEST',
 *           message: result.error,
 *           cause: result,
 *         });
 *       }
 *
 *       // Optionally save transcription to database
 *       await db.insert(transcriptions).values({
 *         userId: ctx.user.id,
 *         text: result.text,
 *         duration: result.duration,
 *         language: result.language,
 *         audioUrl: input.audioUrl,
 *         createdAt: new Date(),
 *       });
 *
 *       return result;
 *     }),
 * });
 * ```
 */
