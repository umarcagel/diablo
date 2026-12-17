import { ScreenFade } from "@/components/screen-fade";
import { appAlert } from "@/lib/app-alert";
import { MaterialIcons } from "@expo/vector-icons";
import { SCREEN_PANEL } from "@/constants/screen";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { clearActivity, loadActivity, type ActivityEntry } from "@/lib/activity";
import { kv } from "@/lib/storage";
import { RefreshButton } from "@/components/refresh-button";

export function ActivityPanel({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<ActivityEntry[]>([]);
  const reload = () => loadActivity(kv).then((l) => setItems([...l].reverse()));
  useEffect(() => {
    void reload();
  }, []);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close activity" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
      <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close activity" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={styles.title}>Activity</Text>
          </View>
          <RefreshButton onPress={reload} />
        </View>
        <Text style={styles.hint}>Everything Diablo AI did with its tools (notes, alarms, web lookups, memory). It stays on this phone.</Text>
        <ScrollView contentContainerStyle={{ paddingBottom: 24 }} style={{ flex: 1, marginTop: 10 }}>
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
              appAlert("Clear the activity log?", "This only removes this list. Your chat, notes and memories are not touched.", [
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
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.28)" },
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  eyebrow: { color: "#77736D", fontSize: 11, fontWeight: "600", letterSpacing: 1 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 22 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  row: { flexDirection: "row", gap: 12, paddingVertical: 8 },
  value: { color: "#1F1D1B", fontSize: 14 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18 },
  clear: { alignItems: "center", marginTop: 12, paddingVertical: 10 },
  clearText: { color: "#B4233C", fontSize: 13, fontWeight: "600" },
});
