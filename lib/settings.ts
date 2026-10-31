import type { KV } from "./storage/store";

export type DiabloSettings = {
  onboarded: boolean;
  /** Send the transcript automatically after a short countdown (you can still edit or cancel). */
  autoSendVoice: boolean;
  speakReplies: boolean;
};

export const defaultSettings: DiabloSettings = {
  onboarded: false,
  autoSendVoice: true,
  speakReplies: true,
};

const KEY = "diablo.settings.v1";

export async function loadSettings(kv: KV): Promise<DiabloSettings> {
  try {
    const raw = await kv.getItem(KEY);
    if (!raw) return defaultSettings;
    const parsed = JSON.parse(raw) as Partial<DiabloSettings>;
    return {
      onboarded: parsed.onboarded === true,
      autoSendVoice: parsed.autoSendVoice !== false,
      speakReplies: parsed.speakReplies !== false,
    };
  } catch {
    return defaultSettings;
  }
}

export async function saveSettings(kv: KV, settings: DiabloSettings): Promise<void> {
  try {
    await kv.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Settings are a convenience; failing to save them must never block the app.
  }
}
