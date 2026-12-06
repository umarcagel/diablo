import { ScreenFade } from "@/components/screen-fade";
import { appAlert } from "@/lib/app-alert";
import { MaterialIcons } from "@expo/vector-icons";
import { LOOK } from "@/constants/look";
import { SCREEN_PANEL } from "@/constants/screen";
import { useCallback, useEffect, useState } from "react";
import { AppState, Linking, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { cancelAlarms, createAlarm, loadAlarms } from "@/lib/alarm-store";
import { alarmScheduler } from "@/lib/alarm-scheduler";
import { nativeAlarm } from "@/lib/alarm-native";
import { loadBriefingOn, loadFlavors, saveBriefingOn, saveFlavors } from "@/lib/alarm-flavors";
import { FLAVORS, type Flavor } from "@/shared/alarm-content";
import { loadStyle, saveStyle, type AlarmStyle } from "@/lib/alarm-style";
import { DEFAULT_INTENSITY, INTENSITIES, MELODIES } from "@/shared/alarm-style";
import { kv } from "@/lib/storage";
import { describeAlarm, formatTime, type AlarmItem, type Repeat } from "@/shared/alarms";

type Props = { onClose: () => void; onTestNow: () => void };

const open = (action: string) =>
  Linking.sendIntent(action).catch(() => Linking.openSettings().catch(() => undefined));

export function AlarmsPanel({ onClose, onTestNow }: Props) {
  const [alarms, setAlarms] = useState<AlarmItem[]>([]);
  const [note, setNote] = useState("");
  const refresh = useCallback(() => void loadAlarms(kv).then(setAlarms), []);
  useEffect(refresh, [refresh]);
  const [h12, setH12] = useState(7);
  const [min, setMin] = useState(0);
  const [pm, setPm] = useState(false);
  const [rep, setRep] = useState<Repeat>("none");
  const [newLabel, setNewLabel] = useState("");
  const hour24 = (h12 % 12) + (pm ? 12 : 0);
  const addManual = async () => {
    const r = await createAlarm(kv, alarmScheduler, { hour: hour24, minute: min, repeat: rep, label: newLabel });
    setNote(r.ok ? `Alarm set for ${describeAlarm(r.alarm)}.` : r.error);
    if (r.ok) setNewLabel("");
    refresh();
  };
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
  const [style, setStyle] = useState<AlarmStyle>({ intensity: DEFAULT_INTENSITY, melody: 0 });
  const [keepReady, setKeepReady] = useState(false);
  useEffect(() => void loadStyle().then(setStyle), []);
  useEffect(() => {
    try {
      setKeepReady(native?.keepAliveEnabled() ?? false);
    } catch {
      /* older build */
    }
    return () => {
      try {
        native?.stopPreview();
      } catch {
        /* ignore */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const changeStyle = (next: AlarmStyle) => {
    setStyle(next);
    void saveStyle(next);
  };
  const preview = (n: number) => {
    try {
      if (!native?.previewMelody(n)) setNote("A preview can't play while an alarm is ringing, or on this build.");
    } catch {
      setNote("This build can't preview melodies yet.");
    }
  };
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
      <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close alarms" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={styles.title}>Talking alarms</Text>
          </View>
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: 24 }} style={{ flex: 1 }}>
          <Text style={styles.hint}>Say or type things like “wake me at 6:30 tomorrow” or “timer for 20 minutes”.</Text>

          <Text style={styles.label}>New alarm</Text>
          <Text style={styles.hint}>Works without internet or an AI key.</Text>
          <View style={styles.pickRow}>
            <View style={styles.stepper}>
              <Pressable android_disableSound accessibilityLabel="Hour up" onPress={() => setH12((h) => (h % 12) + 1)} style={styles.stepBtn}><MaterialIcons name="keyboard-arrow-up" size={26} color="#A31621" /></Pressable>
              <Text style={styles.big}>{h12}</Text>
              <Pressable android_disableSound accessibilityLabel="Hour down" onPress={() => setH12((h) => (h === 1 ? 12 : h - 1))} style={styles.stepBtn}><MaterialIcons name="keyboard-arrow-down" size={26} color="#A31621" /></Pressable>
            </View>
            <Text style={styles.big}>:</Text>
            <View style={styles.stepper}>
              <Pressable android_disableSound accessibilityLabel="Minutes up" onPress={() => setMin((m) => (m + 5) % 60)} style={styles.stepBtn}><MaterialIcons name="keyboard-arrow-up" size={26} color="#A31621" /></Pressable>
              <Text style={styles.big}>{min < 10 ? `0${min}` : min}</Text>
              <Pressable android_disableSound accessibilityLabel="Minutes down" onPress={() => setMin((m) => (m + 55) % 60)} style={styles.stepBtn}><MaterialIcons name="keyboard-arrow-down" size={26} color="#A31621" /></Pressable>
            </View>
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={pm ? "PM, tap for AM" : "AM, tap for PM"} onPress={() => setPm((v) => !v)} style={styles.ampm}>
              <Text style={styles.btnText}>{pm ? "PM" : "AM"}</Text>
            </Pressable>
          </View>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
            {([["none", "Once"], ["daily", "Every day"], ["weekdays", "Weekdays"]] as const).map(([id, text]) => (
              <Pressable android_disableSound key={id} accessibilityRole="button" onPress={() => setRep(id)} style={[styles.chipBtn, rep === id && styles.chipOn]}>
                <Text style={[styles.btnText, rep === id && { color: "#FFFFFF" }]}>{text}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            accessibilityLabel="Alarm label"
            onChangeText={setNewLabel}
            placeholder="Label (optional)"
            placeholderTextColor="#77736D"
            style={styles.labelInput}
            value={newLabel}
          />
          <Pressable tick android_disableSound accessibilityRole="button" onPress={() => void addManual()} style={[styles.btn, { backgroundColor: "#A31621", marginTop: 8 }]}>
            <Text style={[styles.btnText, { color: "#FFFFFF" }]}>Set alarm for {formatTime(hour24, min)}</Text>
          </Pressable>

          <Text style={styles.label}>Your alarms</Text>
          {alarms.length === 0 ? (
            <View style={{ alignItems: "center", gap: 8, paddingVertical: 24 }}>
              <MaterialIcons name="alarm-add" size={40} color={LOOK.faint} />
              <Text style={styles.hint}>No alarms yet. Set one above, or just say “wake me at 6”.</Text>
            </View>
          ) : null}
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
                  appAlert("Delete this alarm?", describeAlarm(a), [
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
              trackColor={{ true: "#A31621", false: "#E7E4DE" }}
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
              <Switch value={flavors.includes(f.id)} onValueChange={(v) => toggleFlavor(f.id, v)} trackColor={{ true: "#A31621", false: "#E7E4DE" }} />
            </View>
          ))}

          <Text style={styles.label}>How hard it rings</Text>
          <Text style={styles.hint}>{INTENSITIES.find((x) => x.id === style.intensity)?.hint} The soft vibration stays the same at every level. Applies to every alarm, including ones already set.</Text>
          <View style={[styles.row, { gap: 8 }]}>
            {INTENSITIES.map((x) => (
              <Pressable android_disableSound key={x.id} accessibilityRole="button" accessibilityState={{ selected: style.intensity === x.id }} onPress={() => changeStyle({ ...style, intensity: x.id })} style={[styles.chipBtn, style.intensity === x.id && styles.chipOn]}>
                <Text style={[styles.btnText, style.intensity === x.id && { color: "#FFFFFF" }]}>{x.label}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>Melody</Text>
          <Text style={styles.hint}>“Mix” starts with the ones that fit your level and moves to more urgent ones the longer the alarm rings. Tap the speaker to hear one.</Text>
          <Pressable android_disableSound accessibilityRole="button" accessibilityState={{ selected: style.melody === 0 }} onPress={() => changeStyle({ ...style, melody: 0 })} style={[styles.row, { paddingVertical: 10 }]}>
            <MaterialIcons name={style.melody === 0 ? "radio-button-checked" : "radio-button-unchecked"} size={22} color="#A31621" />
            <Text style={[styles.value, { flex: 1 }]}>Mix (recommended)</Text>
          </Pressable>
          {MELODIES.map((m) => (
            <View key={m.n} style={styles.row}>
              <Pressable android_disableSound accessibilityRole="button" accessibilityState={{ selected: style.melody === m.n }} onPress={() => changeStyle({ ...style, melody: m.n })} style={{ alignItems: "center", flex: 1, flexDirection: "row", gap: 12 }}>
                <MaterialIcons name={style.melody === m.n ? "radio-button-checked" : "radio-button-unchecked"} size={22} color="#A31621" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.value}>{m.name}</Text>
                  <Text style={styles.hint}>{m.group === "gentle" ? "Gentle" : m.group === "bright" ? "Bright" : "Urgent"}</Text>
                </View>
              </Pressable>
              <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Hear ${m.name}`} hitSlop={8} onPress={() => preview(m.n)} style={styles.close}>
                <MaterialIcons name="volume-up" size={20} color="#A31621" />
              </Pressable>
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
          <Text style={styles.label}>Keep Diablo ready</Text>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.value}>Keep Diablo AI awake in the background</Text>
              <Text style={styles.hint}>Shows one small silent notification and does no work, so it uses almost no battery. It helps phones that put apps to sleep. Your alarms ring without it, and it cannot survive Android's Force stop.</Text>
            </View>
            <Switch
              value={keepReady}
              onValueChange={(v) => {
                try {
                  native?.setKeepAlive(v);
                  setKeepReady(v);
                } catch {
                  setNote("This build can't do that yet.");
                }
              }}
              trackColor={{ true: "#A31621", false: "#E7E4DE" }}
            />
          </View>
          <Text style={[styles.hint, { marginTop: 6 }]}>
            On Samsung phones also open Settings, then Battery, then Background usage limits, and add Diablo AI to “Never sleeping apps”. Never use Force stop on Diablo AI: close it by swiping it away from recent apps instead.
          </Text>
          {!native ? <Text style={[styles.hint, { marginTop: 8 }]}>This build is using simple notification alarms. The lock-screen alarm needs the newest Diablo AI.</Text> : null}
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
  eyebrow: { color: "#A31621", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 22 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  label: { color: "#A31621", fontSize: 13, fontWeight: "700", letterSpacing: 1, marginBottom: 8, marginTop: 18, textTransform: "uppercase" },
  row: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 8 },
  value: { color: "#1F1D1B", fontSize: 15 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18 },
  pickRow: { alignItems: "center", flexDirection: "row", gap: 12, justifyContent: "center", marginTop: 8 },
  stepper: { alignItems: "center" },
  stepBtn: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 12, height: 36, justifyContent: "center", width: 64 },
  big: { color: "#1F1D1B", fontSize: 32, fontWeight: "700", minWidth: 44, textAlign: "center" },
  ampm: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 12, justifyContent: "center", marginLeft: 8, paddingHorizontal: 18, paddingVertical: 14 },
  chipBtn: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 999, flex: 1, paddingVertical: 10 },
  chipOn: { backgroundColor: "#A31621" },
  labelInput: { backgroundColor: "#FFFFFF", borderColor: "#E7E4DE", borderRadius: 12, borderWidth: 1, color: "#1F1D1B", fontSize: 15, marginTop: 8, paddingHorizontal: 12, paddingVertical: 8 },
  btn: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 16, paddingVertical: 12 },
  btnText: { color: "#1F1D1B", fontSize: 14, fontWeight: "600" },
});
