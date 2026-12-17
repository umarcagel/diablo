import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";

import { RefreshButton } from "@/components/refresh-button";
import { ScreenFade } from "@/components/screen-fade";
import { SCREEN_PANEL } from "@/constants/screen";
import { nativeBool, nativeJson } from "@/lib/phone-control";
import type { ScanResult, WatchResult } from "@/shared/guardian";

type Found = { at: number; scan: ScanResult | null; watch: WatchResult | null; watching: boolean; error: string };

/** One page that answers "is Diablo watching, and did it find anything?". Everything is read on this phone. */
export function SecurityPanel({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    setBusy(true);
    await new Promise((r) => setTimeout(r, 30)); // let the screen draw before the scan starts
    try {
      const sc = nativeJson("guardianScan", 8);
      const wt = nativeJson("guardianWatch");
      setF({
        at: Date.now(),
        scan: sc.ok ? (sc.data as unknown as ScanResult) : null,
        watch: wt.ok ? (wt.data as unknown as WatchResult) : null,
        watching: nativeBool("guardianMonitoring"),
        error: sc.ok ? "" : sc.error ?? "The check could not run on this version.",
      });
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void check();
  }, [check]);

  const toggle = (on: boolean) => {
    nativeJson(on ? "guardianStart" : "guardianStop");
    setF((cur) => (cur ? { ...cur, watching: nativeBool("guardianMonitoring") } : cur));
  };

  const risky = (f?.scan?.apps ?? []).filter((a) => a.score >= 25).slice(0, 8);
  const special = f?.watch ? [...f.watch.accessibility.map((a) => `${a.name} (accessibility)`), ...f.watch.admins.map((a) => `${a.name} (device admin)`), ...f.watch.listeners.map((a) => `${a.name} (reads notifications)`)] : [];
  const calm = !!f && !f.error && risky.length === 0 && special.length === 0;

  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={styles.panel}>
        <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <Text numberOfLines={1} style={styles.title}>Security</Text>
          <View style={{ flex: 1 }} />
          <RefreshButton label="Check now" onPress={check} />
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 36 }}>
          <View style={styles.card}>
            <View style={styles.setRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.value}>Watch in the background</Text>
                <Text style={styles.hint}>{f?.watching ? "On. Checks every hour and tells you about risky new apps." : "Off. Nothing is watching while you are away."}</Text>
              </View>
              <Switch value={!!f?.watching} onValueChange={toggle} />
            </View>
          </View>

          <Text style={styles.hint}>{busy ? "Checking…" : f ? `Last checked ${new Date(f.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. ${f.scan?.scanned ?? 0} apps looked at.` : ""}</Text>

          {f?.error ? <View style={styles.card}><Text style={styles.value}>{f.error}</Text></View> : null}
          {calm ? <View style={styles.card}><Text style={styles.value}>Nothing unusual found.</Text><Text style={styles.hint}>Scores come from the permissions apps ask for. They are hints, not proof.</Text></View> : null}

          {risky.length ? <Text style={styles.section}>Apps to look at</Text> : null}
          {risky.map((a) => (
            <View key={a.pkg} style={styles.card}>
              <Text style={styles.value}>{a.name} · {a.score}/100</Text>
              <Text style={styles.hint}>{a.reasons.slice(0, 3).join(". ") || "Asks for a lot of permissions."}</Text>
            </View>
          ))}

          {special.length ? <Text style={styles.section}>Special access given to apps</Text> : null}
          {special.length ? <View style={styles.card}><Text style={styles.hint}>{special.join("\n")}</Text></View> : null}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 22 },
  section: { color: "#1F1D1B", fontSize: 15, fontWeight: "700", marginTop: 16 },
  value: { color: "#1F1D1B", fontSize: 15 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18, marginTop: 2 },
  card: { backgroundColor: "#F9F8F5", borderRadius: 16, gap: 4, marginTop: 8, padding: 14 },
  setRow: { alignItems: "center", flexDirection: "row", gap: 8, justifyContent: "space-between" },
});
