import { MaterialIcons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { actionsFor, classify, linkIn, shareTitle, type ShareAction, type SharePayload } from "@/shared/share";

export function SharePanel({ payload, onChoose, onClose }: { payload: SharePayload; onChoose: (a: ShareAction) => void; onClose: () => void }) {
  const kind = classify(payload);
  const actions = actionsFor(kind, payload);
  const preview = (linkIn(payload.text) ?? payload.text).trim().slice(0, 240);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>SHARED TO DIABLO</Text>
            <Text style={styles.title}>{shareTitle(kind, payload)}</Text>
          </View>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.close}>
            <MaterialIcons name="close" size={22} color="#A31621" />
          </Pressable>
        </View>
        {preview ? <Text style={styles.preview} numberOfLines={5}>{preview}</Text> : null}
        {payload.files.length ? <Text style={styles.hint} numberOfLines={2}>{payload.files.slice(0, 3).map((f) => f.name).join(", ")}{payload.files.length > 3 ? "…" : ""}</Text> : null}
        <Text style={styles.hint}>Nothing is sent to an AI unless you choose to ask Diablo.</Text>
        {actions.length === 0 ? <Text style={styles.hint}>Diablo can use shared text, links, pictures and PDFs.</Text> : null}
        {actions.map((a) => (
          <Pressable key={a.action} android_disableSound accessibilityRole="button" onPress={() => onChoose(a.action)} style={styles.btn}>
            <Text style={styles.btnText}>{a.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 28, borderTopRightRadius: 28, bottom: 0, elevation: 14, gap: 12, left: 0, padding: 20, paddingBottom: 28, position: "absolute", right: 0 },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  eyebrow: { color: "#A31621", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 24, marginTop: 2 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  preview: { backgroundColor: "#F9F8F5", borderRadius: 16, color: "#1F1D1B", fontSize: 14, lineHeight: 20, padding: 12 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18 },
  btn: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 999, paddingVertical: 14 },
  btnText: { color: "#1F1D1B", fontSize: 15, fontWeight: "600" },
});
