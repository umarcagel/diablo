import { MaterialIcons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { clearActivity, loadActivity, type ActivityEntry } from "@/lib/activity";
import { kv } from "@/lib/storage";

export function ActivityPanel({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<ActivityEntry[]>([]);
  useEffect(() => {
    void loadActivity(kv).then((l) => setItems([...l].reverse()));
  }, []);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close activity" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>TRUST & SAFETY</Text>
            <Text style={styles.title}>Activity</Text>
          </View>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close activity" onPress={onClose} style={styles.close}>
            <MaterialIcons name="close" size={22} color="#A31621" />
          </Pressable>
        </View>
        <Text style={styles.hint}>Everything Diablo AI did with its tools (notes, alarms, web lookups, memory). It stays on this phone.</Text>
        <ScrollView style={{ maxHeight: 420, marginTop: 10 }}>
          {items.length === 0 ? <Text style={styles.hint}>Nothing yet.</Text> : null}
          {items.map((e, i) => (
            <View key={`${e.at}-${i}`} style={styles.row}>
              <MaterialIcons name={e.ok ? "check-circle" : "error-outline"} size={18} color={e.ok ? "#2E9E5B" : "#B4233C"} />
              <View style={{ flex: 1 }}>
                <Text style={styles.value}>{e.summary}</Text>
                <Text style={styles.hint}>
                  {new Date(e.at).toLocaleString()} · {e.tool}
                </Text>
              </View>
            </View>
          ))}
        </ScrollView>
        {items.length > 0 ? (
          <Pressable android_disableSound
            accessibilityRole="button"
            onPress={() =>
              Alert.alert("Clear the activity log?", "This only removes this list. Your chat, notes and memories are not touched.", [
                { text: "Keep", style: "cancel" },
                { text: "Clear log", style: "destructive", onPress: () => void clearActivity(kv).then(() => setItems([])) },
              ])
            }
            style={styles.clear}
          >
            <Text style={styles.clearText}>Clear activity log…</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 28, borderTopRightRadius: 28, bottom: 0, elevation: 14, left: 0, padding: 22, paddingBottom: 32, position: "absolute", right: 0 },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 8 },
  eyebrow: { color: "#A31621", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 26, marginTop: 2 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  row: { flexDirection: "row", gap: 10, paddingVertical: 7 },
  value: { color: "#1F1D1B", fontSize: 14 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18 },
  clear: { alignItems: "center", marginTop: 12, paddingVertical: 10 },
  clearText: { color: "#B4233C", fontSize: 13, fontWeight: "600" },
});
