import { ScreenFade } from "@/components/screen-fade";
import { MaterialIcons } from "@expo/vector-icons";
import { SCREEN_PANEL } from "@/constants/screen";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { addWatch, autoOn, lastRunAt, latestReports, loadWatches, removeWatch, runMonitors, setAuto, setToDrive, toDriveOn } from "@/lib/monitor";
import type { Watch, WatchKind } from "@/shared/monitor";

const KINDS: { id: WatchKind; label: string; hint: string }[] = [
  { id: "web", label: "Website", hint: "https://shop.example.com/phones" },
  { id: "youtube", label: "YouTube", hint: "@channelname" },
  { id: "telegram", label: "Telegram", hint: "@publicchannel" },
];

export function MonitorPanel({ onClose, onReport }: { onClose: () => void; onReport: (text: string) => void }) {
  const [watches, setWatches] = useState<Watch[]>([]);
  const [kind, setKind] = useState<WatchKind>("web");
  const [target, setTarget] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [auto, setAutoState] = useState(true);
  const [drive, setDrive] = useState(false);
  const [last, setLast] = useState<string | null>(null);
  const [report, setReport] = useState("");

  const reload = useCallback(async () => {
    setWatches(await loadWatches());
    setAutoState(await autoOn());
    setDrive(await toDriveOn());
    setLast(await lastRunAt());
    setReport((await latestReports())[0]?.text ?? "");
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  const add = async () => {
    const r = await addWatch(kind, target);
    if (r.ok) {
      setTarget("");
      setStatus(`Now watching ${r.watch.label}.`);
    } else setStatus(r.error);
    void reload();
  };

  const runNow = async () => {
    setBusy(true);
    setStatus("Checking… this can take a minute.");
    const r = await runMonitors();
    if (r.ok) {
      setStatus("Report ready.");
      onReport(r.report);
    } else setStatus(r.error);
    setBusy(false);
    void reload();
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
      <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={styles.title}>Daily price watch</Text>
          </View>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {status ? <Text style={styles.status}>{status}</Text> : null}
          <Text style={styles.hint}>
            Diablo checks what you add once a day and writes a report of new products and prices. It reads public pages only. Instagram, Facebook, TikTok and X cannot be watched yet. For YouTube it reads titles and descriptions, not the spoken audio.
          </Text>

          <Text style={styles.section}>Add something to watch</Text>
          <View style={styles.chips}>
            {KINDS.map((k) => (
              <Pressable key={k.id} android_disableSound accessibilityRole="button" onPress={() => setKind(k.id)} style={[styles.chip, kind === k.id && styles.chipOn]}>
                <Text style={[styles.chipText, kind === k.id && styles.chipTextOn]}>{k.label}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            accessibilityLabel="What to watch"
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setTarget}
            placeholder={KINDS.find((k) => k.id === kind)?.hint}
            placeholderTextColor="#85817B"
            style={styles.input}
            value={target}
          />
          <Pressable android_disableSound accessibilityRole="button" onPress={() => void add()} style={styles.primary}>
            <Text style={styles.primaryText}>Add to watch list</Text>
          </Pressable>

          <Text style={styles.section}>Watch list</Text>
          {watches.length === 0 ? <Text style={styles.hint}>Nothing yet.</Text> : null}
          {watches.map((w) => (
            <View key={w.id} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{w.label}</Text>
                <Text style={styles.hint} numberOfLines={1}>{w.kind === "web" ? w.target : w.kind}</Text>
              </View>
              <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Stop watching ${w.label}`} onPress={() => void removeWatch(w.id).then(reload)} style={styles.remove}>
                <MaterialIcons name="close" size={18} color="#4A4743" />
              </Pressable>
            </View>
          ))}

          <Text style={styles.section}>Daily report</Text>
          <View style={styles.switchRow}>
            <Text style={[styles.hint, { flex: 1 }]}>Check once a day when Diablo is opened, with an 8:00 reminder</Text>
            <Switch accessibilityLabel="Daily check" value={auto} onValueChange={(v) => { setAutoState(v); void setAuto(v); }} />
          </View>
          <View style={styles.switchRow}>
            <Text style={[styles.hint, { flex: 1 }]}>Also add each report to a Google Doc (needs Google & backups)</Text>
            <Switch accessibilityLabel="Add reports to Google Doc" value={drive} onValueChange={(v) => { setDrive(v); void setToDrive(v); }} />
          </View>
          <Pressable android_disableSound accessibilityRole="button" disabled={busy} onPress={() => void runNow()} style={[styles.secondary, busy && { opacity: 0.5 }]}>
            <Text style={styles.secondaryText}>Check everything now</Text>
          </Pressable>
          {last ? <Text style={styles.hint}>Last checked {last.slice(0, 16).replace("T", " ")}.</Text> : null}
          {report ? (
            <View style={styles.reportBox}>
              <Text selectable style={styles.report}>{report}</Text>
            </View>
          ) : null}
          <View style={{ height: 24 }} />
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  eyebrow: { color: "#A31621", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 22 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  status: { backgroundColor: "#F0EEE9", borderRadius: 12, color: "#1F1D1B", fontSize: 14, lineHeight: 20, marginBottom: 6, padding: 12 },
  section: { color: "#1F1D1B", fontFamily: "serif", fontSize: 20, marginTop: 20 },
  hint: { color: "#4A4743", fontSize: 14, lineHeight: 21, marginTop: 6 },
  chips: { flexDirection: "row", gap: 8, marginTop: 10 },
  chip: { backgroundColor: "#F0EEE9", borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 },
  chipOn: { backgroundColor: "#A31621" },
  chipText: { color: "#1F1D1B", fontSize: 14, fontWeight: "600" },
  chipTextOn: { color: "#FFFFFF" },
  input: { backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, color: "#1F1D1B", fontSize: 14, marginBottom: 10, marginTop: 12, padding: 12 },
  row: { alignItems: "center", flexDirection: "row", gap: 12, marginTop: 10 },
  name: { color: "#1F1D1B", fontSize: 15, fontWeight: "700" },
  remove: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 999, height: 34, justifyContent: "center", width: 34 },
  switchRow: { alignItems: "center", flexDirection: "row", gap: 12, marginTop: 8 },
  primary: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, paddingVertical: 14 },
  primaryText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  secondary: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 999, marginTop: 12, paddingVertical: 14 },
  secondaryText: { color: "#1F1D1B", fontSize: 15, fontWeight: "600" },
  reportBox: { backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, marginTop: 12, padding: 12 },
  report: { color: "#1F1D1B", fontSize: 13, lineHeight: 19 },
});
