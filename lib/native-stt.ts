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
  /** Wait this long in real silence before finishing. Keeps listening across Android's own early stops. */
  patientMs?: number;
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
  const patient = h.patientMs && h.patientMs > 0 ? h.patientMs : 0;
  // Patient mode: words from finished segments are kept here, the segment being spoken is in `best`.
  let committed = "";
  let manualStop = false;
  let lastActivity = Date.now();
  let restarts = 0;
  const startedAt = Date.now();
  const all = () => [committed, best].filter(Boolean).join(" ").trim();
  const silenceMs = patient ? Math.min(patient, 60_000) : 4000;
  const startOptions: Record<string, unknown> = {
    lang: h.lang ?? "en-US",
    interimResults: true,
    continuous: patient > 0,
    // Be patient with pauses so a short breath doesn't end the recording (some phones ignore these, hence patient mode).
    androidIntentOptions: {
      EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: silenceMs,
      EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: Math.max(3500, silenceMs - 500),
    },
  };
  let watchdog: ReturnType<typeof setInterval> | null = null;
  const subs: Array<{ remove(): void }> = [];
  const finish = () => {
    if (watchdog) clearInterval(watchdog);
    watchdog = null;
    subs.forEach((s) => s.remove());
    subs.length = 0;
    beeps(false);
  };
  subs.push(
    M.addListener("result", (e) => {
      const text = String(e?.results?.[0]?.transcript ?? "").trim();
      if (text) {
        best = text;
        lastActivity = Date.now();
      }
      if (patient && e?.isFinal && best) {
        committed = all();
        best = "";
      }
      if (!e?.isFinal || patient) h.onPartial(patient ? all() : best);
    }),
    M.addListener("error", (e) => {
      if (done) return;
      const code = String(e?.error ?? "unknown");
      if (code === "aborted") return;
      // Patient mode: Android gives up on silence early; keep waiting (the end handler restarts it).
      if (patient && (code === "no-speech" || code === "speech-timeout") && !manualStop) return;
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
      if (all()) {
        if (patient) {
          // Something went wrong mid-way, but the words so far are still worth keeping.
          done = true;
          finish();
          h.onFinal(all());
        }
        return;
      }
      done = true;
      finish();
      h.onError(friendlySttError(code, e?.message), code);
    }),
    M.addListener("end", () => {
      if (done) return;
      if (patient && !manualStop && Date.now() - lastActivity < patient && Date.now() - startedAt < 5 * 60_000 && restarts < 300) {
        // Android stopped on its own but the user may still be talking: start listening again, quietly.
        committed = all();
        best = "";
        restarts += 1;
        setTimeout(() => {
          if (done || manualStop) return;
          try {
            M.start(startOptions);
          } catch {
            done = true;
            finish();
            if (committed) h.onFinal(committed);
            else h.onError(friendlySttError("no-speech"), "no-speech");
          }
        }, 250);
        return;
      }
      done = true;
      finish();
      const text = patient ? all() : best;
      if (text) h.onFinal(text);
      else h.onError(friendlySttError("no-speech"), "no-speech");
    }),
  );
  beeps(true);
  setTimeout(() => beeps(false), patient ? 330_000 : 75_000); // safety: never leave the phone muted
  M.start(startOptions);
  if (patient) {
    // Our own silence clock: finish after `patient` ms with no new words (also if nothing was said at all).
    watchdog = setInterval(() => {
      if (done || manualStop) return;
      if (Date.now() - lastActivity >= patient) {
        manualStop = true;
        try {
          M.stop();
        } catch {
          /* the end handler or abort will clean up */
        }
      }
    }, 500);
  }
  return {
    stop: () => {
      manualStop = true;
      M.stop();
    },
    abort: () => {
      manualStop = true;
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
