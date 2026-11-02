/**
 * Android's built-in speech recognition (free, no API key, no cloud credits of ours).
 *
 * The native module is loaded lazily and defensively: if it is missing or the
 * phone has no speech service, `nativeSttAvailable()` is false and the app
 * falls back to cloud transcription.
 */
import { nativeAlarm } from "./alarm-native";

function beeps(on: boolean) {
  try {
    const m = nativeAlarm();
    if (on) m?.muteBeeps();
    else setTimeout(() => m?.unmuteBeeps(), 700); // the stop sound plays just after listening ends
  } catch {
    /* optional */
  }
}

type Mod = {
  ExpoSpeechRecognitionModule: {
    start(opts: Record<string, unknown>): void;
    stop(): void;
    abort(): void;
    isRecognitionAvailable(): boolean;
    requestPermissionsAsync(): Promise<{ granted: boolean }>;
    supportsOnDeviceRecognition?(): boolean;
    androidTriggerOfflineModelDownload?(opts: { locale: string }): Promise<{ status?: string; message?: string }>;
    addListener(event: string, cb: (e: any) => void): { remove(): void };
  };
};

function load(): Mod | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-speech-recognition") as Mod;
  } catch {
    return null;
  }
}

export function nativeSttAvailable(): boolean {
  try {
    return Boolean(load()?.ExpoSpeechRecognitionModule.isRecognitionAvailable());
  } catch {
    return false;
  }
}

export function friendlySttError(code: string, message?: string): string {
  switch (code) {
    case "no-speech":
    case "speech-timeout":
      return "I didn't hear anything. Tap the microphone and speak after it starts listening.";
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone or speech permission is blocked. Allow it in Android Settings > Apps > Diablo AI > Permissions.";
    case "network":
      return "Android's speech service needs internet (or a downloaded offline language). Check your connection.";
    case "audio-capture":
      return "The microphone is busy or unavailable. Close other apps that use it and try again.";
    case "language-not-supported":
      return "Android's speech service doesn't support this language. Check Android Settings > Google > Speech.";
    case "busy":
      return "Android's speech service is busy. Wait a moment and try again.";
    default:
      return message ? `Speech recognition failed: ${message}` : "Speech recognition failed. Please try again.";
  }
}

export type NativeSession = { stop(): void; abort(): void };

/**
 * Start listening. `onPartial` receives live text, `onFinal` the finished text,
 * `onError` a readable message. Exactly one of onFinal/onError ends the session.
 */
export async function startNativeStt(h: {
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string, code: string) => void;
  lang?: string;
}): Promise<NativeSession | null> {
  const mod = load();
  if (!mod) return null;
  const M = mod.ExpoSpeechRecognitionModule;
  const perm = await M.requestPermissionsAsync();
  if (!perm.granted) {
    h.onError(friendlySttError("not-allowed"), "not-allowed");
    return null;
  }
  let best = "";
  let done = false;
  let triedOffline = false;
  const startOptions: Record<string, unknown> = {
    lang: h.lang ?? "en-US",
    interimResults: true,
    continuous: false,
    // Be patient with pauses so a short breath doesn't end the recording.
    androidIntentOptions: {
      EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 4000,
      EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: 3500,
    },
  };
  const subs: Array<{ remove(): void }> = [];
  const finish = () => {
    subs.forEach((s) => s.remove());
    subs.length = 0;
    beeps(false);
  };
  subs.push(
    M.addListener("result", (e) => {
      const text = String(e?.results?.[0]?.transcript ?? "").trim();
      if (text) best = text;
      if (!e?.isFinal) h.onPartial(best);
    }),
    M.addListener("error", (e) => {
      if (done) return;
      const code = String(e?.error ?? "unknown");
      if (code === "aborted") return;
      // No internet: try once more using the phone's own offline speech pack, if it has one.
      if (code === "network" && !best && !triedOffline && M.supportsOnDeviceRecognition?.()) {
        triedOffline = true;
        try {
          M.start({ ...startOptions, requiresOnDeviceRecognition: true });
          return;
        } catch {
          /* report the original error below */
        }
      }
      // A "no-speech" error after some words were heard is still a usable result.
      if (best) return;
      done = true;
      finish();
      h.onError(friendlySttError(code, e?.message), code);
    }),
    M.addListener("end", () => {
      if (done) return;
      done = true;
      finish();
      if (best) h.onFinal(best);
      else h.onError(friendlySttError("no-speech"), "no-speech");
    }),
  );
  beeps(true);
  setTimeout(() => beeps(false), 75_000); // safety: never leave the phone muted
  M.start(startOptions);
  return {
    stop: () => M.stop(),
    abort: () => {
      done = true;
      finish();
      M.abort();
    },
  };
}

/** Whether this phone can recognise speech without internet, for the Voice settings screen. */
export function offlineSpeechSupported(): boolean {
  try {
    return Boolean(load()?.ExpoSpeechRecognitionModule.supportsOnDeviceRecognition?.());
  } catch {
    return false;
  }
}

/** Ask Android to download the offline speech pack (Android 13+); returns a short message for the user. */
export async function downloadOfflineSpeech(locale = "en-US"): Promise<string> {
  try {
    const M = load()?.ExpoSpeechRecognitionModule;
    if (!M?.androidTriggerOfflineModelDownload) return "This phone doesn't offer a download from here. Use “Open speech settings” instead.";
    const r = await M.androidTriggerOfflineModelDownload({ locale });
    return r?.message || (r?.status ? `Download status: ${r.status}.` : "Download requested. Android will finish it in the background.");
  } catch (e) {
    return `Couldn't start the download${e instanceof Error && e.message ? `: ${e.message}` : ""}. Try “Open speech settings”.`;
  }
}
