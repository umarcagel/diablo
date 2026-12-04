import { MaterialIcons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { LOOK } from "@/constants/look";
import { NAV_PAD } from "@/constants/nav";
import { ASK_MODES, type AskMode } from "@/shared/ask-mode";

export function AskModeSheet({ value, onPick, onClose }: { value: AskMode; onPick: (m: AskMode) => void; onClose: () => void }) {
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
        <Text style={styles.title}>For this question</Text>
        {ASK_MODES.map((m) => (
          <Pressable key={m.id} accessibilityRole="button" onPress={() => onPick(m.id)} style={styles.row}>
            <View style={[styles.iconWrap, value === m.id && { backgroundColor: LOOK.accent }]}>
              <MaterialIcons name={m.icon as keyof typeof MaterialIcons.glyphMap} size={20} color={value === m.id ? "#FFFFFF" : LOOK.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{m.label}</Text>
              <Text style={styles.hint}>{m.hint}</Text>
            </View>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { backgroundColor: LOOK.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, bottom: 0, elevation: 14, left: 0, paddingBottom: NAV_PAD, paddingHorizontal: 20, paddingTop: 20, position: "absolute", right: 0 },
  title: { color: LOOK.muted, fontSize: 13, letterSpacing: 1, marginBottom: 8, textTransform: "uppercase" },
  row: { alignItems: "center", flexDirection: "row", gap: 12, minHeight: 60, paddingVertical: 4 },
  iconWrap: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, height: 40, justifyContent: "center", width: 40 },
  label: { color: LOOK.ink, fontSize: 16, fontWeight: "600" },
  hint: { color: LOOK.muted, fontSize: 13, lineHeight: 18 },
});
