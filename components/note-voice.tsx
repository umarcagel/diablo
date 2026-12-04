import { MaterialIcons } from "@expo/vector-icons";
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { LOOK } from "@/constants/look";
import { fmtTime } from "@/shared/note-attachments";

/** Record a voice note for a note. Tap the red button to start, tap again to keep it. */
export function VoiceRecorder({ onDone, onCancel }: { onDone: (uri: string, ms: number) => void; onCancel: () => void }) {
  const rec = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(rec, 250);
  const [on, setOn] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => () => {
    void rec.stop().catch(() => undefined);
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
  }, [rec]);
  const toggle = async () => {
    try {
      if (!on) {
        const p = await requestRecordingPermissionsAsync();
        if (!p.granted) return setErr("Microphone permission is blocked. Allow it in Android Settings > Apps > Diablo AI > Permissions.");
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await rec.prepareToRecordAsync();
        rec.record();
        setOn(true);
      } else {
        const ms = state.durationMillis;
        await rec.stop();
        setOn(false);
        if (rec.uri) onDone(rec.uri, ms);
        else setErr("The recording could not be saved.");
      }
    } catch {
      setErr("Recording did not work. Try again.");
      setOn(false);
    }
  };
  return (
    <View style={styles.wrap}>
      <Text style={styles.time}>{fmtTime(on ? state.durationMillis : 0)}</Text>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={on ? "Stop and keep" : "Start recording"} onPress={() => void toggle()} style={[styles.btn, on && { backgroundColor: LOOK.ink }]}>
        <MaterialIcons name={on ? "stop" : "mic"} size={32} color={LOOK.card} />
      </Pressable>
      <Text style={styles.hint}>{on ? "Tap to stop and keep it" : "Tap to start recording"}</Text>
      {err ? <Text style={[styles.hint, { color: LOOK.danger }]}>{err}</Text> : null}
      <Pressable android_disableSound accessibilityRole="button" onPress={onCancel} style={styles.cancel}>
        <Text style={styles.hint}>Cancel</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", gap: 12, paddingVertical: 12 },
  time: { color: LOOK.ink, fontSize: 32, fontWeight: "700" },
  btn: { alignItems: "center", backgroundColor: LOOK.danger, borderRadius: 999, height: 72, justifyContent: "center", width: 72 },
  hint: { color: LOOK.muted, fontSize: 13 },
  cancel: { alignItems: "center", justifyContent: "center", minHeight: 44, paddingHorizontal: 16 },
});
