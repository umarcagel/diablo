import { ScreenFade } from "@/components/screen-fade";
import { appAlert } from "@/lib/app-alert";
import { MaterialIcons } from "@expo/vector-icons";
import { SCREEN_PANEL } from "@/constants/screen";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { clearShortcuts, deleteShortcut, learningOn, loadShortcuts, setLearningOn } from "@/lib/learned";
import { pendingCount } from "@/lib/pending";
import type { Shortcut } from "@/shared/learned";

export function ShortcutsPanel({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<Shortcut[]>([]);
  const [on, setOn] = useState(true);
  const [waiting, setWaiting] = useState(0);
  const refresh = useCallback(() => {
    void loadShortcuts().then(setItems);
    void learningOn().then(setOn);
    void pendingCount().then(setWaiting);
  }, []);
  useEffect(refresh, [refresh]);
  const active = items.filter((s) => s.active);
  const learning = items.filter((s) => !s.active);

  const row = (s: Shortcut) => (
    <View key={s.id} style={styles.row}>
      <View style={{ flex: 1 }}>
        <Text style={styles.value}>“{s.example}”</Text>
        <Text style={styles.hint}>
          {s.active ? `Handled on the phone · used ${s.uses} ${s.uses === 1 ? "time" : "times"}` : `Seen ${s.seen} time${s.seen === 1 ? "" : "s"}, learns after 2`}
        </Text>
      </View>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Forget this shortcut" hitSlop={8} onPress={() => void deleteShortcut(s.id).then(refresh)}>
        <MaterialIcons name="delete-outline" size={22} color="#B4233C" />
      </Pressable>
    </View>
  );

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close shortcuts" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
      <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close shortcuts" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={styles.title}>Learned shortcuts</Text>
          </View>
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: 24 }} style={{ flex: 1 }}>
          <Text style={styles.hint}>
            When you ask for something simple the same way twice (like “my gym reminder”) and the AI sets it up, Diablo AI remembers that phrase and handles it on the phone from then on: instantly, free, and without internet.
          </Text>
          <View style={[styles.row, { marginTop: 10 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.value}>Learn from how I use it</Text>
              <Text style={styles.hint}>Only simple alarms, tasks and notes are learned. Nothing leaves this phone.</Text>
            </View>
            <Switch
              value={on}
              onValueChange={(v) => {
                setOn(v);
                void setLearningOn(v);
              }}
              trackColor={{ true: "#A31621", false: "#E7E4DE" }}
            />
          </View>

          <Text style={styles.label}>Learned ({active.length})</Text>
          {active.length === 0 ? <Text style={styles.hint}>Nothing yet. Keep using Diablo AI and this list will grow.</Text> : active.map(row)}
          {learning.length ? <Text style={styles.label}>Still learning ({learning.length})</Text> : null}
          {learning.map(row)}

          <Text style={styles.label}>Saved for when you're online</Text>
          <Text style={styles.hint}>{waiting ? `${waiting} question${waiting === 1 ? "" : "s"} waiting. I'll answer when the internet is back.` : "No questions waiting."}</Text>

          {items.length ? (
            <Pressable
              android_disableSound
              accessibilityRole="button"
              onPress={() =>
                appAlert("Forget all shortcuts?", "Diablo AI will go back to asking the AI for these. Your chats, notes and alarms are not touched.", [
                  { text: "Keep", style: "cancel" },
                  { text: "Forget all", style: "destructive", onPress: () => void clearShortcuts().then(refresh) },
                ])
              }
              style={[styles.btn, { marginTop: 16 }]}
            >
              <Text style={styles.btnText}>Forget all learned shortcuts…</Text>
            </Pressable>
          ) : null}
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
  row: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 8 },
  value: { color: "#1F1D1B", fontSize: 15 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18 },
  btn: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 999, paddingVertical: 10 },
  btnText: { color: "#1F1D1B", fontSize: 14, fontWeight: "600" },
});
