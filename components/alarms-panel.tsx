import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { Alert, AppState, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";

import { cancelAlarms, createAlarm, loadAlarms } from "@/lib/alarm-store";
import { alarmScheduler } from "@/lib/alarm-scheduler";
import { nativeAlarm } from "@/lib/alarm-native";
import { loadBriefingOn, loadFlavors, saveBriefingOn, saveFlavors } from "@/lib/alarm-flavors";
import { FLAVORS, type Flavor } from "@/shared/alarm-content";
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
  const [flavors, setFlavors] = useState<Flavor[]>([]);
  const [briefingOn, setBriefingOn] = useState(true);
  useEffect(() => void loadBriefingOn().then(setBriefingOn), []);
  useEffect(() => void loadFlavors().then(setFlavors), []);
  const toggleFlavor = (id: Flavor, on: boolean) => {
    const next = on ? [...flavors, id] : flavors.filter((f) => f !== id);
    setFlavors(next);
    void saveFlavors(next);
    setNote(next.length === 0 ? "Nothing selected: the alarm will use short built-in messages." : "Saved. New alarms use this mix; repeating alarms refresh when you next open the app.");
  };
  const native = nativeAlarm();
  const readStatus = () => {
    try {
      return { exact: native?.canScheduleExact() ?? null, full: native?.canUseFullScreen() ?? null };
    } catch {
      return { exact: null, full: null };
    }
  };
  const [status, setStatus] = useState(readStatus);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") setStatus(readStatus());
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const chip = (ok: boolean | null) => (ok === null ? "" : ok ? "  ✓ allowed" : "  ✗ not allowed yet");

  const testInOneMinute = async () => {
    const r = await createAlarm(kv, alarmScheduler, { minutesFromNow: 1, label: "Test alarm" });
    setNote(r.ok ? "Test alarm set for one minute from now. Close the app or lock the phone and wait." : r.error);
    refresh();
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close alarms" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>ALARMS</Text>
            <Text style={styles.title}>Talking alarms</Text>
          </View>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close alarms" onPress={onClose} style={styles.close}>
            <MaterialIcons name="close" size={22} color="#B3202A" />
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
              <Pressable android_disableSound
                accessibilityRole="button"
                accessibilityLabel="Delete alarm"
                hitSlop={8}
                onPress={() =>
                  Alert.alert("Delete this alarm?", describeAlarm(a), [
                    { text: "Keep", style: "cancel" },
                    { text: "Delete", style: "destructive", onPress: () => void cancelAlarms(kv, alarmScheduler, a.id).then(refresh) },
                  ])
                }
              >
                <MaterialIcons name="delete-outline" size={22} color="#B4233C" />
              </Pressable>
            </View>
          ))}

          <Text style={styles.label}>Wake-up by voice</Text>
          <Text style={styles.hint}>While the alarm shows on your lock screen, just say “I'm up” or “snooze”. After “I'm up”, I read a short briefing.</Text>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.value}>Morning briefing</Text>
              <Text style={styles.hint}>Date, your reminder and open tasks. Applies to alarms you set from now on.</Text>
            </View>
            <Switch
              value={briefingOn}
              onValueChange={(v) => {
                setBriefingOn(v);
                void saveBriefingOn(v);
              }}
              trackColor={{ true: "#B3202A", false: "#D9CFCF" }}
            />
          </View>

          <Text style={styles.label}>What the alarm says</Text>
          <Text style={styles.hint}>Longer pieces are easier to hear when you are asleep. Mixed together, in order, from gentle to firm. Songs and poems are classics in the public domain or written for Diablo AI.</Text>
          {FLAVORS.map((f) => (
            <View key={f.id} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.value}>{f.label}</Text>
                <Text style={styles.hint}>{f.hint}</Text>
              </View>
              <Switch value={flavors.includes(f.id)} onValueChange={(v) => toggleFlavor(f.id, v)} trackColor={{ true: "#B3202A", false: "#D9CFCF" }} />
            </View>
          ))}

          <Text style={styles.label}>Try it</Text>
          <Pressable android_disableSound accessibilityRole="button" onPress={onTestNow} style={styles.btn}>
            <Text style={styles.btnText}>Ring a test alarm now</Text>
          </Pressable>
          <Pressable android_disableSound accessibilityRole="button" onPress={() => void testInOneMinute()} style={[styles.btn, { marginTop: 8 }]}>
            <Text style={styles.btnText}>Test in 1 minute (works with app closed)</Text>
          </Pressable>
          {note ? <Text style={[styles.hint, { marginTop: 8 }]}>{note}</Text> : null}

          <Text style={styles.label}>Make it ring reliably</Text>
          <Text style={styles.hint}>Do these once. Each button opens the right Android screen for Diablo AI.</Text>
          <Pressable android_disableSound accessibilityRole="button" onPress={() => (native ? native.openExactAlarmSettings() : void Linking.sendIntent("android.settings.REQUEST_SCHEDULE_EXACT_ALARM").catch(() => Linking.openSettings()))} style={[styles.btn, { marginTop: 8 }]}>
            <Text style={styles.btnText}>1. Alarms & reminders{chip(status.exact)}</Text>
          </Pressable>
          <Pressable android_disableSound accessibilityRole="button" onPress={() => (native ? native.openFullScreenSettings() : void Linking.openSettings())} style={[styles.btn, { marginTop: 8 }]}>
            <Text style={styles.btnText}>2. Show alarm on lock screen{chip(status.full)}</Text>
          </Pressable>
          <Pressable android_disableSound accessibilityRole="button" onPress={() => (native ? native.openBatterySettings() : void Linking.sendIntent("android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS").catch(() => Linking.openSettings()))} style={[styles.btn, { marginTop: 8 }]}>
            <Text style={styles.btnText}>3. Battery: don't restrict Diablo AI</Text>
          </Pressable>
          <Pressable android_disableSound accessibilityRole="button" onPress={() => void Linking.openSettings()} style={[styles.btn, { marginTop: 8 }]}>
            <Text style={styles.btnText}>4. Notifications: allow</Text>
          </Pressable>
          {!native ? <Text style={[styles.hint, { marginTop: 8 }]}>This build is using simple notification alarms. The lock-screen alarm needs the newest Diablo AI.</Text> : null}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 28, borderTopRightRadius: 28, bottom: 0, elevation: 14, left: 0, padding: 22, paddingBottom: 32, position: "absolute", right: 0 },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 12 },
  eyebrow: { color: "#9B1C26", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#231113", fontSize: 24, fontWeight: "700", marginTop: 2 },
  close: { alignItems: "center", backgroundColor: "#FBF8F6", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  label: { color: "#B3202A", fontSize: 13, fontWeight: "700", letterSpacing: 1, marginBottom: 8, marginTop: 18, textTransform: "uppercase" },
  row: { alignItems: "center", flexDirection: "row", gap: 10, paddingVertical: 8 },
  value: { color: "#2E1A1C", fontSize: 15 },
  hint: { color: "#7A6568", fontSize: 12, lineHeight: 18 },
  btn: { alignItems: "center", backgroundColor: "#F3E4E4", borderRadius: 14, paddingVertical: 13 },
  btnText: { color: "#2E1A1C", fontSize: 14, fontWeight: "600" },
});
