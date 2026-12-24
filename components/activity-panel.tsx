import { drainNativeLog, logHealthLine } from "@/lib/native-log";
import { ScreenFade } from "@/components/screen-fade";
import { MaterialIcons } from "@expo/vector-icons";
import { SCREEN_PANEL } from "@/constants/screen";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, StyleSheet, Text, TextInput, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { activityDay, activityDays, activitySize, type ActivityEntry } from "@/lib/activity";
import { FILTERS, matches, sizeText, type Filter } from "@/shared/activity-log";
import { kv } from "@/lib/storage";
import { RefreshButton } from "@/components/refresh-button";

type Row = { key: string; day?: string; entry?: ActivityEntry };
const BATCH = 3; // days read at a time while you scroll

const dayTitle = (d: string): string => {
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  return d === today ? "Today" : d === yesterday ? "Yesterday" : new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
};

export function ActivityPanel({ onClose }: { onClose: () => void }) {
  const [days, setDays] = useState<string[]>([]);
  const [loaded, setLoaded] = useState<Record<string, ActivityEntry[]>>({});
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("All");
  const [total, setTotal] = useState({ entries: 0, bytes: 0 });
  const [health, setHealth] = useState("");
  const busy = useRef(false);
  const searching = query.trim().length > 0 || filter !== "All";

  const more = useCallback(async (list: string[], have: Record<string, ActivityEntry[]>, count: number) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const next = { ...have };
      for (const d of list.filter((x) => !next[x]).slice(0, count)) next[d] = (await activityDay(kv, d)).reverse();
      setLoaded(next);
    } finally { busy.current = false; }
  }, []);
  const reload = useCallback(async () => {
    await drainNativeLog();
    setHealth(logHealthLine(0));
    const list = await activityDays(kv);
    const s = await activitySize(kv);
    setDays(list);
    setTotal({ entries: s.entries, bytes: s.bytes });
    busy.current = false;
    await more(list, {}, BATCH);
  }, [more]);
  useEffect(() => { void reload(); }, [reload]);
  // Searching or filtering looks through the whole history, a few days at a time.
  useEffect(() => { if (searching && days.some((d) => !loaded[d])) void more(days, loaded, 10); }, [searching, days, loaded, more]);

  const rows: Row[] = [];
  for (const d of days) {
    const list = (loaded[d] ?? []).filter((e) => matches(e, query, filter));
    if (!list.length) continue;
    rows.push({ key: `d-${d}`, day: d });
    list.forEach((e, i) => rows.push({ key: `${e.at}-${i}-${d}`, entry: e }));
  }
  const unread = days.some((d) => !loaded[d]);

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
        <Text style={styles.hint}>Everything Diablo did, kept on this phone until you clear it. {total.entries ? `${total.entries.toLocaleString("en-US")} entries, ${sizeText(total.bytes)}.` : ""}</Text>
        {health ? <Text style={styles.hint}>{health}</Text> : null}
        <TextInput value={query} onChangeText={setQuery} placeholder="Search activity" placeholderTextColor="#77736D" style={styles.search} />
        <View style={styles.chips}>
          {FILTERS.map((f) => (
            <Pressable android_disableSound key={f} accessibilityRole="button" accessibilityLabel={`Show ${f}`} onPress={() => setFilter(f)} style={styles.chip}>
              <Text style={[styles.chipText, filter === f && styles.chipOn]}>{f}</Text>
            </Pressable>
          ))}
        </View>
        <FlatList
          style={{ flex: 1, marginTop: 8 }}
          contentContainerStyle={{ paddingBottom: 24 }}
          data={rows}
          keyExtractor={(r) => r.key}
          onEndReachedThreshold={0.4}
          onEndReached={() => { if (!searching && unread) void more(days, loaded, BATCH); }}
          ListEmptyComponent={<Text style={styles.hint}>{days.length && !unread ? "Nothing matches." : days.length ? "Looking…" : "Nothing yet."}</Text>}
          renderItem={({ item }) =>
            item.day ? (
              <Text style={styles.day}>{dayTitle(item.day)}</Text>
            ) : (
              <View style={styles.row}>
                <MaterialIcons name={item.entry!.ok ? "check-circle" : "error-outline"} size={18} color={item.entry!.ok ? "#2E9E5B" : "#B4233C"} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.value}>{item.entry!.summary}</Text>
                  <Text style={styles.hint}>{new Date(item.entry!.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · {item.entry!.tool}</Text>
                </View>
              </View>
            )
          }
        />
        <Text style={styles.hint}>To clear it, just say “clear activity except the last 7 days”. Diablo also tells you if the log grows too big.</Text>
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
  search: { backgroundColor: "#F9F8F5", borderRadius: 12, color: "#1F1D1B", fontSize: 14, marginTop: 8, paddingHorizontal: 12, paddingVertical: 8 },
  chips: { flexDirection: "row", gap: 12, marginTop: 8 },
  chip: { paddingVertical: 4 },
  chipText: { color: "#77736D", fontSize: 13 },
  chipOn: { color: "#A31621", fontWeight: "700" },
  day: { color: "#77736D", fontSize: 12, fontWeight: "600", letterSpacing: 0.5, marginTop: 12, paddingVertical: 4 },
  row: { flexDirection: "row", gap: 12, paddingVertical: 8 },
  value: { color: "#1F1D1B", fontSize: 14 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18 },
});
