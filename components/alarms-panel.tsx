import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { cancelAlarms, createAlarm, loadAlarms } from "@/lib/alarm-store";
import { notificationScheduler } from "@/lib/alarm-scheduler";
import { kv } from "@/lib/storage";
import { describeAlarm, type AlarmItem } from "@/shared/alarms";

type Props = { onClose: () => void; onTestNow: () => void };

const open = (action: string) =>
  Linking.sendIntent(action).catch(() => Linking.openSettings().catch(() => undefined));

export function AlarmsPanel({ onClose, onTestNow }: Props) {
  const [alarms, setAlarms] = useState<AlarmItem[]>([]);
  const [note, setNote] = useState("");
  const refresh = useCallback(() => void loadAlarms(kv).then(setAlarms), []);
  useEffect(refresh, [refresh]);

  const testInOneMinute = async () => {
    const r = await createAlarm(kv, notificationScheduler, { minutesFromNow: 1, label: "Test alarm" });
    setNote(r.ok ? "Test alarm set for one minute from now. Close the app or lock the phone and wait." : r.error);
    refresh();
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close alarms" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>ALARMS</Text>
            <Text style={styles.title}>Talking alarms</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close alarms" onPress={onClose} style={styles.close}>
            <MaterialIcons name="close" size={22} color="#C084FC" />
          </Pressable>
        </View>
        <ScrollView style={{ maxHeight: 460 }}>
          <Text style={styles.hint}>Say or type things like “wake me at 6:30 tomorrow” or “timer for 20 minutes”.</Text>

          <Text style={styles.label}>Your alarms</Text>
          {alarms.length === 0 ? <Text style={styles.hint}>No alarms yet.</Text> : null}
          {alarms.map((a) => (
            <View key={a.id} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.value}>{describeAlarm(a)}</Text>
                {a.label ? <Text style={styles.hint}>{a.label}</Text> : null}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Delete alarm"
                hitSlop={8}
                onPress={() =>
                  Alert.alert("Delete this alarm?", describeAlarm(a), [
                    { text: "Keep", style: "cancel" },
                    { text: "Delete", style: "destructive", onPress: () => void cancelAlarms(kv, notificationScheduler, a.id).then(refresh) },
                  ])
                }
              >
                <MaterialIcons name="delete-outline" size={22} color="#F28BA4" />
              </Pressable>
            </View>
          ))}

          <Text style={styles.label}>Try it</Text>
          <Pressable accessibilityRole="button" onPress={onTestNow} style={styles.btn}>
            <Text style={styles.btnText}>Ring a test alarm now</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => void testInOneMinute()} style={[styles.btn, { marginTop: 8 }]}>
            <Text style={styles.btnText}>Test in 1 minute (works with app closed)</Text>
          </Pressable>
          {note ? <Text style={[styles.hint, { marginTop: 8 }]}>{note}</Text> : null}

          <Text style={styles.label}>Make it reliable on Samsung</Text>
          <Text style={styles.hint}>Do these once so Android never silences Diablo's alarms.</Text>
          <Pressable accessibilityRole="button" onPress={() => void open("android.settings.REQUEST_SCHEDULE_EXACT_ALARM")} style={[styles.btn, { marginTop: 8 }]}>
            <Text style={styles.btnText}>1. Allow exact alarms</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => void open("android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS")} style={[styles.btn, { marginTop: 8 }]}>
            <Text style={styles.btnText}>2. Battery: set Diablo to Unrestricted</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => void Linking.openSettings()} style={[styles.btn, { marginTop: 8 }]}>
            <Text style={styles.btnText}>3. App settings: allow notifications</Text>
          </Pressable>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { backgroundColor: "#15101D", borderTopLeftRadius: 28, borderTopRightRadius: 28, bottom: 0, elevation: 14, left: 0, padding: 22, paddingBottom: 32, position: "absolute", right: 0 },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 12 },
  eyebrow: { color: "#A855F7", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#F6EEFF", fontSize: 24, fontWeight: "700", marginTop: 2 },
  close: { alignItems: "center", backgroundColor: "#0B0710", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  label: { color: "#C084FC", fontSize: 13, fontWeight: "700", letterSpacing: 1, marginBottom: 8, marginTop: 18, textTransform: "uppercase" },
  row: { alignItems: "center", flexDirection: "row", gap: 10, paddingVertical: 8 },
  value: { color: "#F0E7FA", fontSize: 15 },
  hint: { color: "#9A8AA9", fontSize: 12, lineHeight: 18 },
  btn: { alignItems: "center", backgroundColor: "#2A1738", borderRadius: 14, paddingVertical: 13 },
  btnText: { color: "#F0E7FA", fontSize: 14, fontWeight: "600" },
});
