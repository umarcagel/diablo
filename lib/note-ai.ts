import * as FileSystem from "expo-file-system/legacy";

import { notePrompt, type NoteAiAction } from "../shared/note-ai";
import { directStep, directTranscribe, NEED_KEY_MESSAGE } from "./direct";
import { loadSettings } from "./settings";
import { kv } from "./storage";

export async function runNoteAi(action: NoteAiAction, text: string, lang?: string): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  if (!text.trim()) return { ok: false, error: "This note is empty." };
  try {
    const settings = await loadSettings(kv);
    const r = await directStep({ messages: [{ role: "user", content: notePrompt(action, text, lang) }], context: { allowedTools: [] } }, settings);
    if (!r) return { ok: false, error: NEED_KEY_MESSAGE };
    if (r.type !== "final" || !r.text.trim()) return { ok: false, error: "The AI did not give an answer. Try again." };
    return { ok: true, text: r.text.trim() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The AI could not be reached." };
  }
}

export async function transcribeVoiceNote(uri: string): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  try {
    const settings = await loadSettings(kv);
    const t = await directTranscribe(uri, () => FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 }), settings);
    if (t === null) return { ok: false, error: NEED_KEY_MESSAGE };
    return t.trim() ? { ok: true, text: t.trim() } : { ok: false, error: "No speech was found in that recording." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The recording could not be written out." };
  }
}
