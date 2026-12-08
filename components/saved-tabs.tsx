import { Pressable, StyleSheet, Text, View } from "react-native";

/** Two small tabs shared by the Saved pages: Phone notes and Videos. */
export function SavedTabs({ current, onSwitch }: { current: "notes" | "videos"; onSwitch: (to: "notes" | "videos") => void }) {
  return (
    <View style={styles.row}>
      {(["notes", "videos"] as const).map((t) => (
        <Pressable key={t} accessibilityRole="button" onPress={() => current !== t && onSwitch(t)} style={[styles.chip, current === t && styles.on]}>
          <Text style={current === t ? styles.onText : styles.text}>{t === "notes" ? "Phone notes" : "Videos"}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 8, marginBottom: 8 },
  chip: { backgroundColor: "#F9F8F5", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  on: { backgroundColor: "#A31621" },
  text: { color: "#1F1D1B", fontSize: 13, fontWeight: "600" },
  onText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
});
