import { calm, setIfChanged } from "@/lib/calm";
import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";

import { Press as Pressable } from "@/components/press";
import { RefreshButton } from "@/components/refresh-button";
import { ScreenFade } from "@/components/screen-fade";
import { SCREEN_PANEL } from "@/constants/screen";
import { meterDetails, openOverlaySettings, overlayInfo, setOverlay, type OverlayInfo, setMeterDetails, hasUsageAccess, liveSamples, loadApps, loadMeter, openUsageAccess, savePlan, setMeterOn, sinceBoot, type AppUse, type MeterData } from "@/lib/data-meter";
import { appRates, type AppRate, type AppTotal } from "@/shared/lan";
import { averagePerDay, bytes, parseSize, planState, ranges, speed, type Plan } from "@/shared/data-meter";

const APP_DAYS = [1, 7, 30] as const;

/** Data use: live speed, Wi-Fi and mobile totals, data plan, and which apps use the most. */
export function DataMeterPanel({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<MeterData>({ days: {}, on: true, plan: null });
  const [details, setDetails] = useState<boolean>(() => meterDetails());
  const [top, setTop] = useState<AppRate[]>([]);
  const prevApps = useRef<{ at: number; apps: AppTotal[] } | null>(null);
  const [ov, setOv] = useState<OverlayInfo>(() => overlayInfo());
  const [live, setLive] = useState<Array<[number, number]>>([]);
  const [apps, setApps] = useState<AppUse[] | null>(null);
  const [appDays, setAppDays] = useState<(typeof APP_DAYS)[number]>(1);
  const [usage, setUsage] = useState(true);
  const [size, setSize] = useState("");
  const [day, setDay] = useState("1");
  const [period, setPeriod] = useState<Plan["period"]>("month");
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");

  const reload = useCallback(async () => {
    const d = await loadMeter();
    setData(d);
    if (d.plan) { setSize(String(d.plan.limit / 1e9)); setDay(String(d.plan.day)); setPeriod(d.plan.period); }
    const ok = hasUsageAccess();
    setUsage(ok);
    if (ok) { const r = loadApps(appDays); setApps(r.ok ? r.apps : []); }
  }, [appDays]);
  useEffect(() => { void reload(); }, [reload]);
  // Coming back from Android's "Display over other apps" screen: look again.
  useEffect(() => { const t = setInterval(() => { if (calm()) setIfChanged(setOv, overlayInfo()); }, 2000); return () => clearInterval(t); }, []);
  const changeOv = (n: Partial<OverlayInfo>) => { const m = { ...ov, ...n }; setOverlay(m.on, m.size, m.pos); setOv(m); };
  useEffect(() => { const t = setInterval(() => { if (calm()) setLive(liveSamples()); }, 1000); return () => clearInterval(t); }, []);
  // Which apps are using data right now: Android keeps a running total per app, so two readings a few seconds apart give each app's speed (about, and a little late).
  useEffect(() => {
    const read = () => {
      if (!calm() || !hasUsageAccess()) return;
      const r = loadApps(1);
      if (!r.ok) return;
      const at = Date.now();
      const prev = prevApps.current;
      if (prev) setTop(appRates(prev.apps, r.apps, (at - prev.at) / 1000));
      prevApps.current = { at, apps: r.apps };
    };
    read();
    const t = setInterval(read, 5000);
    return () => clearInterval(t);
  }, []);

  const now = new Date();
  const rs = ranges(data.days, now);
  const boot = sinceBoot();
  const cur = live.length ? live[live.length - 1] : [0, 0];
  const peak = Math.max(1, ...live.map((s) => s[0] + s[1]));
  const state = data.plan ? planState(data.days, data.plan, now) : null;

  const save = () => {
    const limit = parseSize(size.includes("g") || size.includes("m") || size.includes("G") || size.includes("M") ? size : `${size} gb`);
    if (!limit) { setNote("Type the size of your bundle, for example 2 GB or 500 MB."); return; }
    const plan: Plan = { limit, period, day: Math.min(28, Math.max(1, parseInt(day, 10) || 1)), count: "mobile" };
    setNote(savePlan(plan) ? "Saved. I will tell you at 80% and when it is used up." : "Could not save that.");
    setEditing(false);
    void reload();
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close data use" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
        <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close data use" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <View style={{ flex: 1 }}><Text numberOfLines={1} style={styles.title}>Data use</Text></View>
          <RefreshButton onPress={() => void reload()} />
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 90 }}>
          <View style={styles.card}>
            <Text style={styles.big}>{speed(cur[0] + cur[1])}</Text>
            <Text style={styles.hint}>↓ {speed(cur[0])}   ↑ {speed(cur[1])}</Text>
            <View style={styles.graph}>
              {live.slice(-60).map((s, i) => <View key={i} style={[styles.bar, { height: Math.max(2, ((s[0] + s[1]) / peak) * 56) }]} />)}
            </View>
            <Text style={styles.hint}>Since the phone started: Wi-Fi {bytes(boot[0] + boot[1])} · Mobile {bytes(boot[2] + boot[3])}</Text>
          </View>

          <View style={styles.card}>
            {rs.map((r) => (
              <View key={r.id} style={styles.row}>
                <Text style={[styles.label, { flex: 1 }]}>{r.label}</Text>
                <View style={{ alignItems: "flex-end" }}>
                  <Text style={styles.value}>{bytes(r.totals.all)}</Text>
                  <Text style={styles.hint}>Wi-Fi {bytes(r.totals.wifi)} · Mobile {bytes(r.totals.mobile)}</Text>
                </View>
              </View>
            ))}
            <Text style={[styles.hint, { marginTop: 8 }]}>Daily average (30 days): {bytes(averagePerDay(data.days, 30, now))}. Counting started when the meter was first switched on.</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.label}>Data plan</Text>
            {state && !editing ? (
              <>
                <Text style={styles.value}>{bytes(state.used)} of {bytes(state.limit)} used ({state.percent}%)</Text>
                <View style={styles.track}><View style={[styles.fill, { width: `${Math.min(100, state.percent)}%` }, state.percent >= 80 && { backgroundColor: "#B4233C" }]} /></View>
                <Text style={styles.hint}>{bytes(state.left)} left for {state.daysLeft} more day{state.daysLeft === 1 ? "" : "s"}, about {bytes(state.perDayLeft)} a day.{state.willPass ? " At this pace you would pass the limit." : ""}</Text>
              </>
            ) : null}
            {!state && !editing ? <Text style={styles.hint}>Tell me your bundle and I will warn you before it runs out. Only mobile data counts.</Text> : null}
            {editing ? (
              <View style={{ gap: 12, marginTop: 8 }}>
                <TextInput value={size} onChangeText={setSize} keyboardType="decimal-pad" placeholder="Bundle size, e.g. 2 (GB)" placeholderTextColor="#77736D" style={styles.input} accessibilityLabel="Bundle size in gigabytes" />
                <View style={{ flexDirection: "row", gap: 12 }}>
                  {(["month", "week", "day"] as const).map((p) => (
                    <Pressable android_disableSound key={p} accessibilityRole="button" onPress={() => setPeriod(p)}><Text style={[styles.chip, period === p && styles.chipOn]}>{p === "month" ? "Monthly" : p === "week" ? "Weekly" : "Daily"}</Text></Pressable>
                  ))}
                </View>
                {period === "month" ? <TextInput value={day} onChangeText={setDay} keyboardType="number-pad" placeholder="Renews on day (1 to 28)" placeholderTextColor="#77736D" style={styles.input} accessibilityLabel="Day of the month it renews" /> : null}
                <View style={{ flexDirection: "row", gap: 16 }}>
                  <Pressable android_disableSound accessibilityRole="button" onPress={save}><Text style={styles.link}>Save</Text></Pressable>
                  <Pressable android_disableSound accessibilityRole="button" onPress={() => setEditing(false)}><Text style={styles.hint}>Cancel</Text></Pressable>
                  {data.plan ? <Pressable android_disableSound accessibilityRole="button" onPress={() => { savePlan(null); setEditing(false); setSize(""); void reload(); }}><Text style={styles.hint}>Remove plan</Text></Pressable> : null}
                </View>
              </View>
            ) : (
              <Pressable android_disableSound accessibilityRole="button" onPress={() => setEditing(true)} style={{ marginTop: 8 }}><Text style={styles.link}>{state ? "Change plan" : "Set my plan"}</Text></Pressable>
            )}
            {note ? <Text style={[styles.hint, { marginTop: 8 }]}>{note}</Text> : null}
          </View>

          {usage ? (
            <View style={styles.card}>
              <Text style={styles.label}>Using data right now</Text>
              {top.length ? top.map((a) => (
                <View key={a.p} style={styles.row}>
                  <Text style={[styles.value, { flex: 1 }]} numberOfLines={1}>{a.n}</Text>
                  <Text style={styles.value}>{speed(a.rate)}</Text>
                </View>
              )) : <Text style={[styles.hint, { marginTop: 6 }]}>No app is using data at the moment. This updates every few seconds and runs a little behind.</Text>}
            </View>
          ) : null}

          <View style={styles.card}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Text style={[styles.label, { flex: 1 }]}>Which apps use data</Text>
              {usage ? APP_DAYS.map((d) => (
                <Pressable android_disableSound key={d} accessibilityRole="button" onPress={() => setAppDays(d)}><Text style={[styles.chip, appDays === d && styles.chipOn]}>{d === 1 ? "Today" : `${d} days`}</Text></Pressable>
              )) : null}
            </View>
            {!usage ? (
              <>
                <Text style={[styles.hint, { marginTop: 8 }]}>To list apps, Android needs you to allow “Usage access” for Diablo AI. It only lets Diablo read how much data each app used. Nothing leaves your phone.</Text>
                <Pressable android_disableSound accessibilityRole="button" onPress={() => void openUsageAccess()} style={{ marginTop: 8 }}><Text style={styles.link}>Allow usage access</Text></Pressable>
              </>
            ) : (apps ?? []).length ? (apps ?? []).map((a) => (
              <View key={a.p} style={styles.row}>
                <Text style={[styles.value, { flex: 1 }]} numberOfLines={1}>{a.n}</Text>
                <View style={{ alignItems: "flex-end" }}>
                  <Text style={styles.value}>{bytes(a.w + a.m)}</Text>
                  <Text style={styles.hint}>Wi-Fi {bytes(a.w)} · Mobile {bytes(a.m)}</Text>
                </View>
              </View>
            )) : <Text style={[styles.hint, { marginTop: 8 }]}>Nothing counted yet.</Text>}
          </View>

          <View style={styles.card}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Speed on the status bar</Text>
                <Text style={styles.hint}>Draws the speed right on the status bar, in simple units (0, 5 KB, 0.1 MB, 1.2 MB). It is how much is moving each second. Other notifications cannot hide it.</Text>
              </View>
              <Switch accessibilityLabel="Show the speed on the status bar" value={ov.on && ov.can} onValueChange={(v) => { if (v && !ov.can) openOverlaySettings(); else changeOv({ on: v }); }} />
            </View>
            {!ov.can ? (
              <Pressable android_disableSound accessibilityRole="button" onPress={openOverlaySettings} style={{ marginTop: 8 }}><Text style={styles.link}>Allow “Display over other apps” for Diablo AI</Text></Pressable>
            ) : ov.on ? (
              <>
                <View style={{ flexDirection: "row", gap: 16, marginTop: 10, alignItems: "center" }}>
                  <Text style={styles.hint}>Size</Text>
                  {([["Small", 13], ["Medium", 16], ["Large", 20], ["Huge", 26]] as const).map(([n, v]) => (
                    <Pressable android_disableSound key={n} accessibilityRole="button" onPress={() => changeOv({ size: v })}><Text style={[styles.chip, ov.size === v && styles.chipOn]}>{n}</Text></Pressable>
                  ))}
                </View>
                <View style={{ flexDirection: "row", gap: 16, marginTop: 4, alignItems: "center" }}>
                  <Text style={styles.hint}>Place</Text>
                  {([["Left", 0], ["Middle", 1], ["Right", 2]] as const).map(([n, v]) => (
                    <Pressable android_disableSound key={n} accessibilityRole="button" onPress={() => changeOv({ pos: v })}><Text style={[styles.chip, ov.pos === v && styles.chipOn]}>{n}</Text></Pressable>
                  ))}
                </View>
                <Text style={[styles.hint, { marginTop: 8 }]}>To see only the speed up there: Settings, then Notifications, then Advanced settings, and hide the notification icons (or hide silent ones). The speed stays.</Text>
              </>
            ) : null}
          </View>

          <View style={[styles.card, { flexDirection: "row", alignItems: "center", gap: 12 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Speed in the status bar</Text>
              <Text style={styles.hint}>A small number at the top of the screen, always there. Add the Diablo data widget from your home screen to see today’s total.</Text>
            </View>
            <Switch accessibilityLabel="Show internet speed in the status bar" value={data.on} onValueChange={(v) => { setMeterOn(v); setData((d) => ({ ...d, on: v })); }} />
          </View>
          <View style={[styles.card, { flexDirection: "row", alignItems: "center", gap: 12 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Today’s totals in the notification</Text>
              <Text style={styles.hint}>Adds a second line when you pull the screen down. Off keeps it small.</Text>
            </View>
            <Switch accessibilityLabel="Show today's totals in the notification" value={details} onValueChange={(v) => { setMeterDetails(v); setDetails(v); }} />
          </View>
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
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 22 },
  card: { backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, marginTop: 12, padding: 14 },
  big: { color: "#1F1D1B", fontFamily: "serif", fontSize: 28 },
  graph: { alignItems: "flex-end", flexDirection: "row", gap: 1, height: 60, marginVertical: 8 },
  bar: { backgroundColor: "#A31621", borderRadius: 1, flex: 1 },
  row: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 6 },
  label: { color: "#1F1D1B", fontSize: 15, fontWeight: "600" },
  value: { color: "#1F1D1B", fontSize: 14 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18 },
  link: { color: "#A31621", fontSize: 14, fontWeight: "600" },
  chip: { color: "#77736D", fontSize: 13, paddingVertical: 4 },
  chipOn: { color: "#A31621", fontWeight: "700" },
  input: { backgroundColor: "#FFFFFF", borderColor: "#E7E4DE", borderRadius: 12, borderWidth: 1, color: "#1F1D1B", fontSize: 14, paddingHorizontal: 12, paddingVertical: 8 },
  track: { backgroundColor: "#E7E4DE", borderRadius: 4, height: 8, marginVertical: 8, overflow: "hidden" },
  fill: { backgroundColor: "#2E9E5B", height: 8 },
});
