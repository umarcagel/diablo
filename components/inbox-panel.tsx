import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from "react-native";

import { acceptSuggestion, dismissSuggestion, loadInbox, scanNotesForTasks, setShotsEnabled, shotsEnabled, undoSuggestion } from "@/lib/inbox";
import { loadPrefs, reminderSelfCheck, rescheduleReminders, savePrefs } from "@/lib/reminders";
import { completeTask, kv, listTasks, updateTaskState } from "@/lib/storage";
import type { TaskItem } from "@/shared/backup";
import type { Suggestion } from "@/shared/inbox";
import { DEFAULT_PREFS, tomorrowKey, type ReminderPrefs } from "@/shared/reminders";

const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

export function InboxPanel({ onClose }: { onClose: () => void }) {
  const { height } = useWindowDimensions();
  const [sugg, setSugg] = useState<Suggestion[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [prefs, setPrefs] = useState<ReminderPrefs>(DEFAULT_PREFS);
  const [problems, setProblems] = useState<string[]>([]);
  const [shots, setShots] = useState(true);

  const refresh = useCallback(async () => {
    setSugg(await loadInbox(kv));
    setTasks(await listTasks(kv, "open"));
    setPrefs(await loadPrefs(kv));
    setProblems((await reminderSelfCheck()).problems);
    setShots(await shotsEnabled(kv));
  }, []);
  useEffect(() => {
    void scanNotesForTasks(kv).then(refresh).catch(refresh);
  }, [refresh]);

  const act = (fn: () => Promise<unknown>) => () => void fn().then(refresh);
  const setP = (next: ReminderPrefs) => {
    setPrefs(next);
    void savePrefs(kv, next).then(() => rescheduleReminders(kv));
  };
  const pending = sugg.filter((s) => s.status === "pending");
  const decided = sugg.filter((s) => s.status !== "pending").slice(-5).reverse();
  const stepHour = (key: "hour" | "quietStart" | "quietEnd", d: number) => setP({ ...prefs, [key]: (prefs[key] + d + 24) % 24 });

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close inbox" onPress={onClose} style={styles.backdrop} />
      <View style={[styles.panel, { height: Math.round(height * 0.88) }]}>
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>TASKS AND SUGGESTIONS</Text>
            <Text style={styles.title}>Inbox</Text>
          </View>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close inbox" onPress={onClose} style={styles.close}>
            <MaterialIcons name="close" size={22} color="#B3202A" />
          </Pressable>
        </View>
        <ScrollView showsVerticalScrollIndicator={false}>
          {problems.length ? (
            <View style={styles.warn}>
              <Text style={styles.warnTitle}>Reminders may not reach you</Text>
              {problems.map((p) => (
                <Text key={p} style={styles.hint}>• {p}</Text>
              ))}
            </View>
          ) : null}

          <Text style={styles.section}>Is this a task? ({pending.length})</Text>
          {pending.length === 0 ? <Text style={styles.hint}>Nothing to ask right now. I check your notes for dates and ask before adding anything.</Text> : null}
          {pending.map((s) => (
            <View key={s.id} style={styles.card}>
              <Text style={styles.cardTitle}>{s.snippet}</Text>
              <Text style={styles.hint}>{s.why}</Text>
              <View style={styles.row}>
                <Pressable android_disableSound accessibilityRole="button" onPress={act(() => acceptSuggestion(kv, s.id))} style={styles.chipOn}>
                  <Text style={styles.chipOnText}>Yes, make it a task</Text>
                </Pressable>
                <Pressable android_disableSound accessibilityRole="button" onPress={act(() => dismissSuggestion(kv, s.id))} style={styles.chip}>
                  <Text style={styles.chipText}>No</Text>
                </Pressable>
              </View>
            </View>
          ))}

          <Text style={styles.section}>Open tasks ({tasks.length})</Text>
          {tasks.length === 0 ? <Text style={styles.hint}>No open tasks.</Text> : null}
          {tasks.map((t) => (
            <View key={t.id} style={styles.card}>
              <Text style={styles.cardTitle}>{t.title}</Text>
              <Text style={styles.hint}>{t.dueDate ? `Due ${t.dueDate}` : "No date"}{t.snoozeCount ? ` · postponed ${t.snoozeCount}×` : ""}</Text>
              <View style={styles.row}>
                <Pressable android_disableSound accessibilityRole="button" onPress={act(() => completeTask(kv, t.id).then(() => rescheduleReminders(kv)))} style={styles.chipOn}>
                  <Text style={styles.chipOnText}>Done</Text>
                </Pressable>
                <Pressable android_disableSound accessibilityRole="button" onPress={act(() => updateTaskState(kv, t.id, { snoozeUntil: tomorrowKey(new Date()) }).then(() => rescheduleReminders(kv)))} style={styles.chip}>
                  <Text style={styles.chipText}>Tomorrow</Text>
                </Pressable>
                <Pressable android_disableSound accessibilityRole="button" onPress={act(() => updateTaskState(kv, t.id, { drop: true }).then(() => rescheduleReminders(kv)))} style={styles.chip}>
                  <Text style={styles.chipText}>Drop</Text>
                </Pressable>
              </View>
            </View>
          ))}

          {decided.length ? <Text style={styles.section}>Recently answered</Text> : null}
          {decided.map((s) => (
            <View key={s.id} style={styles.card}>
              <Text style={styles.cardTitle}>{s.snippet}</Text>
              <Text style={styles.hint}>{s.status === "accepted" ? "Made a task" : "Dismissed"} · from note “{s.noteTitle}”</Text>
              <Pressable android_disableSound accessibilityRole="button" onPress={act(() => undoSuggestion(kv, s.id))} style={[styles.chip, { alignSelf: "flex-start" }]}>
                <Text style={styles.chipText}>Undo</Text>
              </Pressable>
            </View>
          ))}

          <Text style={styles.section}>Reminder settings</Text>
          <View style={styles.setRow}>
            <Text style={styles.value}>Remind me about tasks</Text>
            <Switch value={prefs.enabled} onValueChange={(v) => setP({ ...prefs, enabled: v })} />
          </View>
          {([["hour", "Daily reminder at"], ["quietStart", "Quiet hours start"], ["quietEnd", "Quiet hours end"]] as const).map(([k, label]) => (
            <View key={k} style={styles.setRow}>
              <Text style={styles.value}>{label}</Text>
              <View style={styles.row}>
                <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Earlier ${label}`} onPress={() => stepHour(k, -1)} style={styles.chip}>
                  <Text style={styles.chipText}>−</Text>
                </Pressable>
                <Text style={styles.value}>{hh(prefs[k])}</Text>
                <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Later ${label}`} onPress={() => stepHour(k, 1)} style={styles.chip}>
                  <Text style={styles.chipText}>+</Text>
                </Pressable>
              </View>
            </View>
          ))}
          <View style={styles.setRow}>
            <Text style={[styles.value, { flex: 1 }]}>Look at my new screenshots for tasks</Text>
            <Switch value={shots} onValueChange={(v) => { setShots(v); void setShotsEnabled(kv, v); }} />
          </View>
          <Text style={styles.hint}>Screenshot reading happens on the phone, needs “all files” access, never changes or deletes a screenshot, and skips anything that looks like a password, card number or security code.</Text>
          <Text style={styles.hint}>You can also say “hush reminders until 3pm”. A Sunday review is sent at 17:00.</Text>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 28, borderTopRightRadius: 28, bottom: 0, elevation: 14, left: 0, padding: 20, paddingBottom: 24, position: "absolute", right: 0 },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 10 },
  eyebrow: { color: "#9B1C26", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 26, marginTop: 2 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  section: { color: "#2E1A1C", fontSize: 15, fontWeight: "700", marginTop: 16 },
  value: { color: "#2E1A1C", fontSize: 15 },
  hint: { color: "#7A6568", fontSize: 12, lineHeight: 18, marginTop: 2 },
  card: { backgroundColor: "#FBF7F7", borderRadius: 16, gap: 6, marginTop: 8, padding: 14 },
  cardTitle: { color: "#2E1A1C", fontSize: 15, fontWeight: "600" },
  row: { alignItems: "center", flexDirection: "row", gap: 8, marginTop: 4 },
  setRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginTop: 10 },
  chip: { backgroundColor: "#F3E4E4", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  chipText: { color: "#2E1A1C", fontSize: 13, fontWeight: "600" },
  chipOn: { backgroundColor: "#9B1C26", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  chipOnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" },
  warn: { backgroundColor: "#FFF3E0", borderRadius: 16, marginTop: 4, padding: 14 },
  warnTitle: { color: "#7A3E00", fontSize: 14, fontWeight: "700" },
});
