import { ScreenFade } from "@/components/screen-fade";
import { appAlert } from "@/lib/app-alert";
import { MaterialIcons } from "@expo/vector-icons";
import { SheetGroup, SheetRow } from "@/components/sheet";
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
import { loadSnooze, loadStyle, saveSnooze, saveStyle, type AlarmStyle } from "@/lib/alarm-style";
import { DEFAULT_SNOOZE, SNOOZE_LENGTHS, SNOOZE_LIMITS, limitLabel, type SnoozeRules } from "@/shared/snooze";
import { DEFAULT_INTENSITY, INTENSITIES, MELODIES } from "@/shared/alarm-style";
import { kv } from "@/lib/storage";
import { describeAlarm, formatTime, type AlarmItem, type Repeat } from "@/shared/alarms";
import { DOW_NAMES, describeRule, repeatToRule, ruleToRepeat, shortDate, upcomingMonthly } from "@/shared/repeat-rules";
import { RefreshButton } from "@/components/refresh-button";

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
  const [mode, setMode] = useState<"none" | "daily" | "weekdays" | "monthly">("none");
  const [mWeek, setMWeek] = useState<"last" | 1 | 2 | 3 | 4>("last");
  const [mDow, setMDow] = useState(6);
  const rep: Repeat = mode === "monthly" ? ruleToRepeat(mWeek === "last" ? { kind: "last", dow: mDow } : { kind: "nth", n: mWeek, dow: mDow }) : mode;
  const [newLabel, setNewLabel] = useState("");
  const hour24 = (h12 % 12) + (pm ? 12 : 0);
  const addManual = async () => {
    const r = await createAlarm(kv, alarmScheduler, { hour: hour24, minute: min, repeat: rep, label: newLabel });
    setNote(r.ok ? `Alarm set for ${describeAlarm(r.alarm)}.` : r.duplicate ? `You already have an alarm for ${describeAlarm(r.duplicate)}. Nothing was added.` : r.error);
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
  const [snooze, setSnooze] = useState<SnoozeRules>({ ...DEFAULT_SNOOZE });
  useEffect(() => void loadSnooze().then(setSnooze), []);
  const changeSnooze = (next: SnoozeRules) => {
    setSnooze(next);
    void saveSnooze(next);
  };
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
  
  const testInOneMinute = async () => {
    const r = await createAlarm(kv, alarmScheduler, { minutesFromNow: 1, label: "Test alarm" });
    setNote(r.ok ? "Test alarm set for one minute from now. Close the app or lock the phone and wait." : r.error);
    refresh();
  };

  const Tick = ({ ok }: { ok: boolean | null }) =>
    ok === null ? <MaterialIcons name="chevron-right" size={22} color={LOOK.faint} /> : ok ? <MaterialIcons name="check-circle" size={22} color={LOOK.good} /> : <View style={styles.fix}><Text style={styles.fixText}>Fix</Text></View>;
  const sw = (v: boolean, on: (v: boolean) => void) => <Switch value={v} onValueChange={on} trackColor={{ true: LOOK.accent, false: LOOK.line }} />;

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close alarms" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
        <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close alarms" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color={LOOK.accent} />
          </Pressable>
          <Text numberOfLines={1} style={styles.title}>Alarms</Text>
          <View style={{ flex: 1 }} />
          <RefreshButton onPress={refresh} />
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: 36 }} style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
          <Text style={styles.sub}>Try “wake me at 6:30 tomorrow”. Works without internet.</Text>

          <SheetGroup title="New alarm">
            <View style={styles.pad}>
              <View style={styles.pickRow}>
                <View style={styles.stepper}>
                  <Pressable android_disableSound accessibilityLabel="Hour down" hitSlop={6} onPress={() => setH12((h) => (h === 1 ? 12 : h - 1))} style={styles.stepBtn}><MaterialIcons name="chevron-left" size={20} color={LOOK.accent} /></Pressable>
                  <Text style={styles.big}>{h12}</Text>
                  <Pressable android_disableSound accessibilityLabel="Hour up" hitSlop={6} onPress={() => setH12((h) => (h % 12) + 1)} style={styles.stepBtn}><MaterialIcons name="chevron-right" size={20} color={LOOK.accent} /></Pressable>
                </View>
                <Text style={styles.big}>:</Text>
                <View style={styles.stepper}>
                  <Pressable android_disableSound accessibilityLabel="Minutes down" hitSlop={6} onPress={() => setMin((m) => (m + 55) % 60)} style={styles.stepBtn}><MaterialIcons name="chevron-left" size={20} color={LOOK.accent} /></Pressable>
                  <Text style={styles.big}>{min < 10 ? `0${min}` : min}</Text>
                  <Pressable android_disableSound accessibilityLabel="Minutes up" hitSlop={6} onPress={() => setMin((m) => (m + 5) % 60)} style={styles.stepBtn}><MaterialIcons name="chevron-right" size={20} color={LOOK.accent} /></Pressable>
                </View>
                <View style={styles.ampmWrap}>
                  {(["AM", "PM"] as const).map((t) => (
                    <Pressable key={t} android_disableSound accessibilityRole="button" accessibilityState={{ selected: pm === (t === "PM") }} onPress={() => setPm(t === "PM")} style={[styles.ampm, pm === (t === "PM") && styles.chipOn]}>
                      <Text style={[styles.btnText, pm === (t === "PM") && { color: LOOK.card }]}>{t}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
                {([["none", "Once"], ["daily", "Daily"], ["weekdays", "Weekdays"], ["monthly", "Monthly"]] as const).map(([id, text]) => (
                  <Pressable android_disableSound key={id} accessibilityRole="button" accessibilityState={{ selected: mode === id }} onPress={() => setMode(id)} style={[styles.chipBtn, mode === id && styles.chipOn]}>
                    <Text numberOfLines={1} style={[styles.btnText, mode === id && { color: LOOK.card }]}>{text}</Text>
                  </Pressable>
                ))}
              </View>
              {mode === "monthly" ? (
                <>
                  <View style={{ flexDirection: "row", gap: 4, marginTop: 8 }}>
                    {(["last", 1, 2, 3, 4] as const).map((w) => (
                      <Pressable android_disableSound key={String(w)} accessibilityRole="button" accessibilityState={{ selected: mWeek === w }} onPress={() => setMWeek(w)} style={[styles.chipBtn, mWeek === w && styles.chipOn]}>
                        <Text numberOfLines={1} style={[styles.btnText, mWeek === w && { color: LOOK.card }]}>{w === "last" ? "Last" : w === 1 ? "1st" : w === 2 ? "2nd" : w === 3 ? "3rd" : "4th"}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <View style={{ flexDirection: "row", gap: 4, marginTop: 8 }}>
                    {DOW_NAMES.map((n, d) => (
                      <Pressable android_disableSound key={n} accessibilityLabel={n} accessibilityRole="button" accessibilityState={{ selected: mDow === d }} onPress={() => setMDow(d)} style={[styles.chipBtn, mDow === d && styles.chipOn]}>
                        <Text numberOfLines={1} style={[styles.btnText, mDow === d && { color: LOOK.card }]}>{n.slice(0, 3)}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Text style={styles.note}>
                    {`${describeRule(repeatToRule(rep)!)}. Next: ${upcomingMonthly(repeatToRule(rep)!, hour24, min, new Date(), 3).map(shortDate).join(", ")}.`}
                  </Text>
                </>
              ) : null}
              <View style={{ alignItems: "center", flexDirection: "row", gap: 8, marginTop: 10 }}>
                <TextInput accessibilityLabel="Alarm label" onChangeText={setNewLabel} placeholder="Label (optional)" placeholderTextColor={LOOK.faint} style={[styles.labelInput, { flex: 1 }]} value={newLabel} />
                <Pressable tick android_disableSound accessibilityRole="button" onPress={() => void addManual()} style={styles.primary}>
                  <Text numberOfLines={1} style={styles.primaryText}>Set {formatTime(hour24, min)}</Text>
                </Pressable>
              </View>
            </View>
          </SheetGroup>
          {note ? <Text style={styles.note}>{note}</Text> : null}

          <SheetGroup title="Your alarms">
            {alarms.length === 0 ? (
              <SheetRow icon="alarm-add" label="No alarms yet" hint="Set one above, or just say “wake me at 6”." />
            ) : (
              alarms.map((a) => (
                <SheetRow
                  key={a.id}
                  icon="alarm"
                  label={describeAlarm(a)}
                  hint={a.label || undefined}
                  right={
                    <Pressable
                      android_disableSound
                      accessibilityRole="button"
                      accessibilityLabel="Delete alarm"
                      hitSlop={10}
                      onPress={() =>
                        appAlert("Delete this alarm?", describeAlarm(a), [
                          { text: "Keep", style: "cancel" },
                          { text: "Delete", style: "destructive", onPress: () => void cancelAlarms(kv, alarmScheduler, a.id).then(refresh) },
                        ])
                      }
                    >
                      <MaterialIcons name="delete-outline" size={22} color={LOOK.quiet} />
                    </Pressable>
                  }
                />
              ))
            )}
          </SheetGroup>

          <SheetGroup title="Make it ring reliably">
            <SheetRow icon="alarm-on" label="Alarms and reminders" right={<Tick ok={status.exact} />} onPress={() => (native ? native.openExactAlarmSettings() : void Linking.sendIntent("android.settings.REQUEST_SCHEDULE_EXACT_ALARM").catch(() => Linking.openSettings()))} />
            <SheetRow icon="lock-open" label="Show on the lock screen" right={<Tick ok={status.full} />} onPress={() => (native ? native.openFullScreenSettings() : void Linking.openSettings())} />
            <SheetRow icon="battery-charging-full" label="Battery: don't restrict" right={<Tick ok={null} />} onPress={() => (native ? native.openBatterySettings() : void Linking.sendIntent("android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS").catch(() => Linking.openSettings()))} />
            <SheetRow icon="notifications-none" label="Notifications: allow" right={<Tick ok={null} />} onPress={() => void Linking.openSettings()} />
            <SheetRow
              icon="hourglass-empty"
              label="Keep Diablo awake"
              hint="One small silent notification. Helps phones that put apps to sleep."
              right={sw(keepReady, (v) => {
                try {
                  native?.setKeepAlive(v);
                  setKeepReady(v);
                } catch {
                  setNote("This build can't do that yet.");
                }
              })}
            />
          </SheetGroup>
          <Text style={styles.note}>On Samsung: Settings, Battery, Background usage limits, then add Diablo AI to “Never sleeping apps”. Don't use Force stop; swipe the app away from recent apps instead.</Text>
          {!native ? <Text style={styles.note}>This build is using simple notification alarms. The lock-screen alarm needs the newest Diablo AI.</Text> : null}

          <SheetGroup title="Wake-up by voice">
            <SheetRow icon="record-voice-over" label="Morning briefing" hint="After “I'm up” (or “snooze”) on the lock screen, I read the date, your reminder and open tasks." right={sw(briefingOn, (v) => { setBriefingOn(v); void saveBriefingOn(v); })} />
          </SheetGroup>

          <SheetGroup title="What the alarm says">
            {FLAVORS.map((f) => (
              <SheetRow key={f.id} label={f.label} hint={f.hint} right={sw(flavors.includes(f.id), (v) => toggleFlavor(f.id, v))} />
            ))}
          </SheetGroup>

          <SheetGroup title="How hard it rings">
            <View style={[styles.pad, { flexDirection: "row", gap: 8 }]}>
              {INTENSITIES.map((x) => (
                <Pressable android_disableSound key={x.id} accessibilityRole="button" accessibilityState={{ selected: style.intensity === x.id }} onPress={() => changeStyle({ ...style, intensity: x.id })} style={[styles.chipBtn, style.intensity === x.id && styles.chipOn]}>
                  <Text style={[styles.btnText, style.intensity === x.id && { color: LOOK.card }]}>{x.label}</Text>
                </Pressable>
              ))}
            </View>
          </SheetGroup>
          <Text style={styles.note}>{INTENSITIES.find((x) => x.id === style.intensity)?.hint} Applies to every alarm, including ones already set.</Text>

          <SheetGroup title="Snooze length">
            <View style={[styles.pad, { flexDirection: "row", gap: 8 }]}>
              {SNOOZE_LENGTHS.map((n) => (
                <Pressable android_disableSound key={n} accessibilityRole="button" accessibilityState={{ selected: snooze.minutes === n }} onPress={() => changeSnooze({ ...snooze, minutes: n })} style={[styles.chipBtn, snooze.minutes === n && styles.chipOn]}>
                  <Text style={[styles.btnText, snooze.minutes === n && { color: LOOK.card }]}>{n} min</Text>
                </Pressable>
              ))}
            </View>
          </SheetGroup>
          <SheetGroup title="How many snoozes">
            <View style={[styles.pad, { flexDirection: "row", flexWrap: "wrap", gap: 8 }]}>
              {SNOOZE_LIMITS.map((n) => (
                <Pressable android_disableSound key={n} accessibilityRole="button" accessibilityState={{ selected: snooze.max === n }} onPress={() => changeSnooze({ ...snooze, max: n })} style={[styles.chipBtn, { flexGrow: 1, flexBasis: "30%" }, snooze.max === n && styles.chipOn]}>
                  <Text style={[styles.btnText, snooze.max === n && { color: LOOK.card }]}>{limitLabel(n)}</Text>
                </Pressable>
              ))}
            </View>
          </SheetGroup>
          <Text style={styles.note}>After the last snooze the Snooze button disappears, so the alarm can only be stopped. Applies to every alarm.</Text>

          <SheetGroup title="Melody">
            <SheetRow label="Mix" hint="Starts gentle and gets more urgent the longer it rings" selected={style.melody === 0} onPress={() => changeStyle({ ...style, melody: 0 })} />
            {MELODIES.map((m) => (
              <SheetRow
                key={m.n}
                label={m.name}
                hint={m.group === "gentle" ? "Gentle" : m.group === "bright" ? "Bright" : "Urgent"}
                selected={style.melody === m.n}
                onPress={() => changeStyle({ ...style, melody: m.n })}
                right={
                  <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
                    {style.melody === m.n ? <MaterialIcons name="check" size={22} color={LOOK.accent} /> : null}
                    <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Hear ${m.name}`} hitSlop={10} onPress={() => preview(m.n)}>
                      <MaterialIcons name="volume-up" size={22} color={LOOK.accent} />
                    </Pressable>
                  </View>
                }
              />
            ))}
          </SheetGroup>

          <SheetGroup title="Try it">
            <SheetRow icon="play-arrow" label="Ring a test alarm now" onPress={onTestNow} />
            <SheetRow icon="timer" label="Test in 1 minute" hint="Works with the app closed" onPress={() => void testInOneMinute()} />
          </SheetGroup>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.28)" },
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 4, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  title: { color: LOOK.ink, fontFamily: LOOK.serif, fontSize: 22 },
  sub: { color: LOOK.muted, fontSize: 13, marginBottom: 8 },
  note: { color: LOOK.muted, fontSize: 12, lineHeight: 18, marginBottom: 12, paddingHorizontal: 4 },
  pad: { paddingHorizontal: 14, paddingVertical: 10 },
  pickRow: { alignItems: "center", flexDirection: "row", gap: 4, justifyContent: "space-between" },
  stepper: { alignItems: "center", flexDirection: "row", gap: 0 },
  stepBtn: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, height: 26, justifyContent: "center", width: 26 },
  big: { color: LOOK.ink, fontSize: 22, fontWeight: "700", minWidth: 28, textAlign: "center" },
  ampmWrap: { flexDirection: "row", gap: 4 },
  ampm: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 6 },
  chipBtn: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, flex: 1, paddingVertical: 6 },
  chipOn: { backgroundColor: LOOK.accent },
  labelInput: { backgroundColor: LOOK.bg, borderColor: LOOK.line, borderRadius: 999, borderWidth: 1, color: LOOK.ink, fontSize: 14, paddingHorizontal: 12, paddingVertical: 6 },
  primary: { alignItems: "center", backgroundColor: LOOK.accent, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 },
  primaryText: { color: LOOK.card, fontSize: 14, fontWeight: "600" },
  btnText: { color: LOOK.ink, fontSize: 13, fontWeight: "600" },
  fix: { backgroundColor: LOOK.accent, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  fixText: { color: LOOK.card, fontSize: 12, fontWeight: "700" },
});
