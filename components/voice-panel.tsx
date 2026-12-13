import { ScreenFade } from "@/components/screen-fade";
import { MaterialIcons } from "@expo/vector-icons";
import { SCREEN_PANEL } from "@/constants/screen";
import { useState } from "react";
import { Linking, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { downloadOfflineSpeech, offlineSpeechSupported } from "@/lib/native-stt";

import { trpc } from "@/lib/trpc";
import { PERSONA_STYLES, cleanAddress } from "@/shared/persona";
import { INSTRUCTIONS_MAX, INSTRUCTION_PRESETS, addPreset, cleanInstructions } from "@/shared/instructions";
import type { DiabloSettings } from "@/lib/settings";
import { recentVoiceDiagnostics } from "@/lib/voice/diagnostics";

type Props = {
  /** True when the phone talks to OpenRouter itself (key saved in the app). */
  directMode: boolean;
  /** Status line for direct mode, e.g. which providers can transcribe. */
  directLabel?: string;
  settings: DiabloSettings;
  onChange: (next: DiabloSettings) => void;
  onClose: () => void;
};

export function VoicePanel({ directMode, directLabel, settings, onChange, onClose }: Props) {
  const status = trpc.voice.status.useQuery(undefined, { retry: false, enabled: !directMode });
  const diagnostics = recentVoiceDiagnostics().slice(0, 6);
  const [offlineNote, setOfflineNote] = useState("");
  const offlineOk = offlineSpeechSupported();
  const openIntent = (action: string, fallback: string) =>
    Linking.sendIntent(action).catch(() => {
      setOfflineNote(fallback);
      return Linking.openSettings().catch(() => undefined);
    });

  const providerText = directMode
    ? (directLabel ?? "Ready · direct from this phone")
    : status.isLoading
    ? "Checking…"
    : status.error
      ? "Couldn't reach the Diablo backend"
      : status.data?.openrouter
        ? `Ready · OpenRouter (${status.data.model})`
        : status.data?.forge
          ? "Ready · built-in service"
          : "Not set up: add OPENROUTER_API_KEY on the backend";
  const healthy = directMode ? !directLabel?.startsWith("Not available") : Boolean(status.data?.openrouter || status.data?.forge);

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close voice settings" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
      <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close voice settings" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={styles.title}>Voice</Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={{ paddingBottom: 24 }} style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
        <Text style={styles.label}>Speech to text</Text>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.value}>Use Android voice recognition</Text>
            <Text style={styles.hint}>
              Free, no API key or credits. Uses your phone's own speech service (needs internet, or a downloaded offline language in Android settings). Turn off to use a cloud provider instead.
            </Text>
          </View>
          <Switch
            value={settings.voiceInput === "device"}
            onValueChange={(v) => onChange({ ...settings, voiceInput: v ? "device" : "cloud" })}
          />
        </View>
        <Text style={[styles.hint, { marginBottom: 8, marginTop: 14 }]}>Cloud provider status</Text>
        <View style={styles.row}>
          <View style={[styles.dot, { backgroundColor: !directMode && status.isLoading ? "#D98A0B" : healthy ? "#2E9E5B" : "#B4233C" }]} />
          <Text style={styles.value}>{providerText}</Text>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Check again" onPress={() => void (directMode ? undefined : status.refetch())} hitSlop={8}>
            <MaterialIcons name="refresh" size={20} color="#A31621" />
          </Pressable>
        </View>

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.value}>Send automatically</Text>
            <Text style={styles.hint}>After you speak, the transcript appears for 15 seconds so you can edit or cancel it.</Text>
          </View>
          <Switch value={settings.autoSendVoice} onValueChange={(v) => onChange({ ...settings, autoSendVoice: v })} />
        </View>

        <Text style={[styles.value, { marginTop: 14 }]}>Wait for a pause of</Text>
        <Text style={styles.hint}>How long you can stay silent while dictating before Diablo treats your message as finished. You can always tap stop to finish sooner.</Text>
        <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
          {[5, 10, 15, 30].map((sec) => {
            const on = settings.voiceSilenceSeconds === sec;
            return (
              <Pressable
                key={sec}
                android_disableSound
                accessibilityRole="button"
                accessibilityLabel={`${sec} seconds`}
                onPress={() => onChange({ ...settings, voiceSilenceSeconds: sec })}
                style={{ backgroundColor: on ? "#A31621" : "#F0EEE9", borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 }}
              >
                <Text style={{ color: on ? "#FFFFFF" : "#1F1D1B", fontSize: 14, fontWeight: "600" }}>{sec} s</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.value}>Speak replies aloud</Text>
            <Text style={styles.hint}>Say “stop” or “repeat that” at any time. Recordings stop after 60 seconds.</Text>
          </View>
          <Switch value={settings.speakReplies} onValueChange={(v) => onChange({ ...settings, speakReplies: v })} />
        </View>

        <Text style={styles.label}>Personality</Text>
        <Text style={styles.hint}>
          {PERSONA_STYLES.find((p) => p.id === settings.personaStyle)?.hint} You can also say “drop the act” or “be dramatic again”. Errors, warnings and anything that needs your confirmation are always stated plainly.
        </Text>
        <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
          {PERSONA_STYLES.map((p) => {
            const on = settings.personaStyle === p.id;
            return (
              <Pressable
                key={p.id}
                android_disableSound
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => onChange({ ...settings, personaStyle: p.id })}
                style={{ alignItems: "center", backgroundColor: on ? "#A31621" : "#F0EEE9", borderRadius: 999, flex: 1, paddingVertical: 10 }}
              >
                <Text style={{ color: on ? "#FFFFFF" : "#1F1D1B", fontSize: 14, fontWeight: "600" }}>{p.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[styles.hint, { marginTop: 12 }]}>What Diablo calls you</Text>
        <TextInput
          accessibilityLabel="What Diablo calls you"
          defaultValue={settings.personaAddress}
          maxLength={30}
          onEndEditing={(e) => onChange({ ...settings, personaAddress: cleanAddress(e.nativeEvent.text) })}
          placeholder="my lord"
          placeholderTextColor="#85817B"
          style={{ backgroundColor: "#FFFFFF", borderColor: "#E7E4DE", borderRadius: 12, borderWidth: 1, color: "#1F1D1B", fontSize: 15, marginTop: 6, paddingHorizontal: 12, paddingVertical: 8 }}
        />
        <Text style={[styles.hint, { marginTop: 12 }]}>How should Diablo answer?</Text>
        <TextInput
          key={settings.customInstructions}
          accessibilityLabel="How should Diablo answer?"
          defaultValue={settings.customInstructions}
          maxLength={INSTRUCTIONS_MAX}
          multiline
          onEndEditing={(e) => onChange({ ...settings, customInstructions: cleanInstructions(e.nativeEvent.text) })}
          placeholder="For example: keep answers short and use plain words."
          placeholderTextColor="#85817B"
          style={{ backgroundColor: "#FFFFFF", borderColor: "#E7E4DE", borderRadius: 12, borderWidth: 1, color: "#1F1D1B", fontSize: 15, marginTop: 6, minHeight: 72, paddingHorizontal: 12, paddingVertical: 8, textAlignVertical: "top" }}
        />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
          {INSTRUCTION_PRESETS.map((p) => (
            <Pressable
              key={p.id}
              android_disableSound
              accessibilityRole="button"
              onPress={() => onChange({ ...settings, customInstructions: addPreset(settings.customInstructions, p.text) })}
              style={{ backgroundColor: "#F0EEE9", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}
            >
              <Text style={{ color: "#1F1D1B", fontSize: 14 }}>{p.label}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.value}>Deeper, slower voice</Text>
            <Text style={styles.hint}>Lowers the pitch of the phone's own voice. Only used in Full mode.</Text>
          </View>
          <Switch value={settings.deeperVoice} onValueChange={(v) => onChange({ ...settings, deeperVoice: v })} />
        </View>

        <Text style={styles.label}>Without internet</Text>
        <Text style={styles.hint}>
          {offlineOk
            ? "This phone can understand speech offline once its offline speech pack is downloaded. Diablo AI switches to it by itself when there's no internet."
            : "This phone doesn't report offline speech support. You can still try the downloads below."}
        </Text>
        <Pressable
          android_disableSound
          accessibilityRole="button"
          onPress={() => void downloadOfflineSpeech().then(setOfflineNote)}
          style={[styles.offBtn, { marginTop: 10 }]}
        >
          <Text style={styles.offText}>Download offline speech pack</Text>
        </Pressable>
        <Pressable
          android_disableSound
          accessibilityRole="button"
          onPress={() => void openIntent("android.settings.VOICE_INPUT_SETTINGS", "Open Android Settings > General management > Voice input, then choose the speech service and download your language.")}
          style={[styles.offBtn, { marginTop: 8 }]}
        >
          <Text style={styles.offText}>Open speech settings</Text>
        </Pressable>
        <Pressable
          android_disableSound
          accessibilityRole="button"
          onPress={() => void openIntent("android.speech.tts.engine.INSTALL_TTS_DATA", "Open Android Settings > General management > Text-to-speech and download a voice for offline use.")}
          style={[styles.offBtn, { marginTop: 8 }]}
        >
          <Text style={styles.offText}>Get offline voice for replies</Text>
        </Pressable>
        {offlineNote ? <Text style={[styles.hint, { marginTop: 8 }]}>{offlineNote}</Text> : null}

        <Text style={styles.label}>Recent voice checks</Text>
        {diagnostics.length === 0 ? (
          <Text style={styles.hint}>Nothing recorded yet. Details appear here after you use the microphone. They never include audio, transcripts or keys.</Text>
        ) : (
          diagnostics.map((d) => (
            <Text key={d.at + d.stage} style={[styles.diag, { color: d.ok ? "#77736D" : "#B4233C" }]}>
              {d.at.slice(11, 19)} · {d.stage} · {d.ok ? "ok" : "failed"}
              {d.reason ? ` · ${d.reason}` : ""}
              {d.bytes !== undefined ? ` · ${Math.round(d.bytes / 1024)} KB` : ""}
            </Text>
          ))
        )}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.28)" },
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  eyebrow: { color: "#77736D", fontSize: 11, fontWeight: "600", letterSpacing: 1 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 22 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  label: { color: "#77736D", fontSize: 12, fontWeight: "600", letterSpacing: 1, marginBottom: 6, marginTop: 20, textTransform: "uppercase" },
  row: { alignItems: "center", flexDirection: "row", gap: 12 },
  dot: { borderRadius: 999, height: 10, width: 10 },
  value: { color: "#1F1D1B", flex: 1, fontSize: 15 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18, marginTop: 4 },
  offBtn: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 16, paddingVertical: 12 },
  offText: { color: "#1F1D1B", fontSize: 14, fontWeight: "600" },
  switchRow: { alignItems: "center", flexDirection: "row", gap: 12, marginTop: 16 },
  diag: { fontSize: 12, lineHeight: 18 },
});
