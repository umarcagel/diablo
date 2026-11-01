import { MaterialIcons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";

import { trpc } from "@/lib/trpc";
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
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>VOICE SETTINGS</Text>
            <Text style={styles.title}>Voice</Text>
          </View>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close voice settings" onPress={onClose} style={styles.close}>
            <MaterialIcons name="close" size={22} color="#B3202A" />
          </Pressable>
        </View>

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
            <MaterialIcons name="refresh" size={20} color="#B3202A" />
          </Pressable>
        </View>

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.value}>Send automatically</Text>
            <Text style={styles.hint}>After you speak, the transcript appears for 15 seconds so you can edit or cancel it.</Text>
          </View>
          <Switch value={settings.autoSendVoice} onValueChange={(v) => onChange({ ...settings, autoSendVoice: v })} />
        </View>

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.value}>Speak replies aloud</Text>
            <Text style={styles.hint}>Say “stop” or “repeat that” at any time. Recordings stop after 60 seconds.</Text>
          </View>
          <Switch value={settings.speakReplies} onValueChange={(v) => onChange({ ...settings, speakReplies: v })} />
        </View>

        <Text style={styles.label}>Recent voice checks</Text>
        {diagnostics.length === 0 ? (
          <Text style={styles.hint}>Nothing recorded yet. Details appear here after you use the microphone. They never include audio, transcripts or keys.</Text>
        ) : (
          diagnostics.map((d) => (
            <Text key={d.at + d.stage} style={[styles.diag, { color: d.ok ? "#7A6568" : "#B4233C" }]}>
              {d.at.slice(11, 19)} · {d.stage} · {d.ok ? "ok" : "failed"}
              {d.reason ? ` · ${d.reason}` : ""}
              {d.bytes !== undefined ? ` · ${Math.round(d.bytes / 1024)} KB` : ""}
            </Text>
          ))
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 28, borderTopRightRadius: 28, bottom: 0, elevation: 14, left: 0, padding: 22, paddingBottom: 32, position: "absolute", right: 0 },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 12 },
  eyebrow: { color: "#9B1C26", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#231113", fontSize: 24, fontWeight: "700", marginTop: 2 },
  close: { alignItems: "center", backgroundColor: "#FBF8F6", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  label: { color: "#B3202A", fontSize: 13, fontWeight: "700", letterSpacing: 1, marginBottom: 8, marginTop: 18, textTransform: "uppercase" },
  row: { alignItems: "center", flexDirection: "row", gap: 10 },
  dot: { borderRadius: 999, height: 10, width: 10 },
  value: { color: "#2E1A1C", flex: 1, fontSize: 15 },
  hint: { color: "#7A6568", fontSize: 12, lineHeight: 18, marginTop: 3 },
  switchRow: { alignItems: "center", flexDirection: "row", gap: 12, marginTop: 16 },
  diag: { fontSize: 12, lineHeight: 18 },
});
