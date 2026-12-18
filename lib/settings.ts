import { DEFAULT_STEP_CAP, clampCap } from "../shared/browser-act";
import { DEFAULT_EFFORT, isEffort, type EffortId } from "../shared/effort";
import { DEFAULT_ENABLED_SKILLS, getSkill } from "../shared/skills";
import { DEFAULT_ADDRESS, DEFAULT_STYLE, cleanAddress, isPersonaStyle, type PersonaStyle } from "../shared/persona";
import { cleanInstructions } from "../shared/instructions";
import { isProviderId, type ProviderId } from "../shared/providers";
import type { KV } from "./storage/store";

export type DiabloSettings = {
  onboarded: boolean;
  /** Send the transcript automatically after a short countdown (you can still edit or cancel). */
  autoSendVoice: boolean;
  /** How long a pause (in seconds) must last before dictation counts as finished. */
  voiceSilenceSeconds: number;
  speakReplies: boolean;
  /** Diablo's personality: full, light or off. */
  personaStyle: PersonaStyle;
  /** What Diablo calls you. */
  personaAddress: string;
  /** The person's own standing notes on how Diablo should answer. */
  customInstructions: string;
  /** Slower, lower voice (applies in Full mode). */
  deeperVoice: boolean;
  /** The most actions Diablo may take in the browser for one request before it stops and asks. */
  browserStepCap: number;
  /** How many steps Diablo may take for one request. */
  effort: EffortId;
  /** "device" uses Android's built-in speech recognition (free); "cloud" records and uploads to a provider. */
  voiceInput: "device" | "cloud";
  /** Provider tried first. */
  defaultProvider: ProviderId;
  /** Move to another saved provider when one is rate limited, out of quota or down. */
  autoSwitch: boolean;
  /** Optional per-provider model overrides. Empty means the provider's default. */
  models: Partial<Record<ProviderId, string>>;
  /** Ids of the skills that are switched on. */
  enabledSkills: string[];
  skillsVersion?: number;
};

export const defaultSettings: DiabloSettings = {
  onboarded: false,
  autoSendVoice: true,
  voiceSilenceSeconds: 15,
  speakReplies: true,
  personaStyle: DEFAULT_STYLE,
  personaAddress: DEFAULT_ADDRESS,
  customInstructions: "",
  deeperVoice: true,
  browserStepCap: DEFAULT_STEP_CAP,
  effort: DEFAULT_EFFORT,
  voiceInput: "device",
  defaultProvider: "openrouter",
  autoSwitch: true,
  models: {},
  enabledSkills: [...DEFAULT_ENABLED_SKILLS],
};

const KEY = "diablo.settings.v1";

export async function loadSettings(kv: KV): Promise<DiabloSettings> {
  try {
    const raw = await kv.getItem(KEY);
    if (!raw) return defaultSettings;
    const parsed = JSON.parse(raw) as Partial<DiabloSettings>;
    const models: Partial<Record<ProviderId, string>> = {};
    if (parsed.models && typeof parsed.models === "object") {
      for (const [k, v] of Object.entries(parsed.models)) {
        if (isProviderId(k) && typeof v === "string" && v.trim()) models[k] = v.trim().slice(0, 100);
      }
    }
    return {
      onboarded: parsed.onboarded === true,
      autoSendVoice: parsed.autoSendVoice !== false,
      voiceSilenceSeconds: [5, 10, 15, 30].includes(Number(parsed.voiceSilenceSeconds)) ? Number(parsed.voiceSilenceSeconds) : 15,
      speakReplies: parsed.speakReplies !== false,
      personaStyle: isPersonaStyle(parsed.personaStyle) ? parsed.personaStyle : DEFAULT_STYLE,
      personaAddress: cleanAddress(parsed.personaAddress),
      customInstructions: cleanInstructions(parsed.customInstructions),
      deeperVoice: parsed.deeperVoice !== false,
      browserStepCap: parsed.browserStepCap === undefined ? DEFAULT_STEP_CAP : clampCap(parsed.browserStepCap),
      effort: isEffort(parsed.effort) ? parsed.effort : DEFAULT_EFFORT,
      voiceInput: parsed.voiceInput === "cloud" ? "cloud" : "device",
      defaultProvider: isProviderId(parsed.defaultProvider) ? parsed.defaultProvider : "openrouter",
      autoSwitch: parsed.autoSwitch !== false,
      models,
      enabledSkills: Array.isArray(parsed.enabledSkills)
        ? [
            ...parsed.enabledSkills.filter((id): id is string => typeof id === "string" && Boolean(getSkill(id))),
            // Skills added after a user saved their list are offered switched on once (skills v2: web).
            ...(((parsed as { skillsVersion?: number }).skillsVersion ?? 1) < 2 && !parsed.enabledSkills.includes("web") ? ["web"] : []),
            // The browser skill (1.26.0) is offered switched on once.
            ...(((parsed as { skillsVersion?: number }).skillsVersion ?? 1) < 3 && !parsed.enabledSkills.includes("browser") ? ["browser"] : []),
            // The video skill (1.30.0) is offered switched on once.
            ...(((parsed as { skillsVersion?: number }).skillsVersion ?? 1) < 4 && !parsed.enabledSkills.includes("video") ? ["video"] : []),
            // The reports skill (1.31.0) is offered switched on once.
            ...(((parsed as { skillsVersion?: number }).skillsVersion ?? 1) < 5 && !parsed.enabledSkills.includes("reports") ? ["reports"] : []),
            // The tasks and reminders skill (1.36.0) is offered switched on once.
            ...(((parsed as { skillsVersion?: number }).skillsVersion ?? 1) < 6 && !parsed.enabledSkills.includes("reminders") ? ["reminders"] : []),
            // The read-aloud skill (1.37.0) is offered switched on once.
            ...(((parsed as { skillsVersion?: number }).skillsVersion ?? 1) < 7 && !parsed.enabledSkills.includes("reader") ? ["reader"] : []),
            // The devices and PC skills (3.32.0) are offered switched on once, so the AI can use the connections.
            ...(((parsed as { skillsVersion?: number }).skillsVersion ?? 1) < 8 ? ["phone-link", "pc-control"].filter((id) => !(parsed.enabledSkills as string[]).includes(id)) : []),
          ]
        : [...DEFAULT_ENABLED_SKILLS],
      skillsVersion: 8,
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
