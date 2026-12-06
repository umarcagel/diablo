import { MaterialIcons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { ATTACH_CHOICES, type AttachChoice } from "@/shared/attach-choices";

export function AttachSheet({ onChoose, onClose }: { onChoose: (c: AttachChoice) => void; onClose: () => void }) {
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
        <Text style={styles.title}>Attach</Text>
        {ATTACH_CHOICES.map((c) => (
          <Pressable key={c.id} android_disableSound accessibilityRole="button" onPress={() => onChoose(c.id)} style={styles.row}>
            <View style={styles.iconWrap}>
              <MaterialIcons name={c.icon as keyof typeof MaterialIcons.glyphMap} size={22} color="#A31621" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{c.label}</Text>
              {c.hint ? <Text style={styles.hint}>{c.hint}</Text> : null}
            </View>
          </Pressable>
        ))}
        <Pressable android_disableSound accessibilityRole="button" onPress={onClose} style={styles.cancel}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.28)" },
  panel: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 28, borderTopRightRadius: 28, bottom: 0, elevation: 14, gap: 4, left: 0, padding: 20, paddingBottom: 28, position: "absolute", right: 0 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 20, marginBottom: 8 },
  row: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 12 },
  iconWrap: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 999, height: 44, justifyContent: "center", width: 44 },
  label: { color: "#1F1D1B", fontSize: 16, fontWeight: "600" },
  hint: { color: "#77736D", fontSize: 12, marginTop: 1 },
  cancel: { alignItems: "center", marginTop: 6, paddingVertical: 12 },
  cancelText: { color: "#77736D", fontSize: 15, fontWeight: "600" },
});
