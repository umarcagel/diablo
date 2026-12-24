import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { Press as Pressable } from "@/components/press";
import { QrCode } from "@/components/qr-code";
import { ScreenFade } from "@/components/screen-fade";
import { SCREEN_PANEL } from "@/constants/screen";
import { scanWifi, startShare, stopShare, type ShareResult } from "@/lib/lan";
import { bytes } from "@/shared/data-meter";
import { deviceNote, deviceTitle, type Device } from "@/shared/lan";

/** Wi-Fi devices: who is on this Wi-Fi, and "Share Diablo" to give this installed app to another phone on it. */
export function DevicesPanel({ onClose, onConnect }: { onClose: () => void; onConnect?: () => void }) {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [share, setShare] = useState<ShareResult | null>(null);

  const scan = useCallback(async () => {
    setBusy(true); setErr("");
    const r = await scanWifi();
    setBusy(false);
    if (r.ok) setDevices(r.devices); else { setDevices(null); setErr(r.error || "The scan did not work."); }
  }, []);

  const startSharing = async () => { setShare(await startShare()); };
  const stopSharing = async () => { await stopShare(); setShare(null); };
  useEffect(() => () => { void stopShare(); }, []);

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close Wi-Fi devices" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
        <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close Wi-Fi devices" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <View style={{ flex: 1 }}><Text numberOfLines={1} style={styles.title}>Wi-Fi devices</Text></View>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 90 }}>
          <View style={styles.card}>
            <Text style={styles.label}>Share Diablo</Text>
            <Text style={styles.hint}>Gives this installed Diablo to another Android phone on the same Wi-Fi or hotspot. No internet needed. They scan the code, download, and tap Install.</Text>
            {share && share.ok ? (
              <View style={{ marginTop: 12 }}>
                <QrCode text={share.url} size={220} />
                <Text style={[styles.hint, { textAlign: "center", marginTop: 8 }]}>{share.url}</Text>
                <Text style={[styles.hint, { textAlign: "center", marginTop: 4 }]}>About {bytes(share.size)}. Closes by itself in {share.minutes} minutes. They may need to allow installing from their browser and tap Keep if it warns.</Text>
                <Pressable android_disableSound accessibilityRole="button" onPress={() => void stopSharing()} style={{ alignSelf: "center", marginTop: 8 }}><Text style={styles.link}>Stop sharing</Text></Pressable>
              </View>
            ) : (
              <Pressable android_disableSound accessibilityRole="button" onPress={() => void startSharing()} style={{ marginTop: 8 }}><Text style={styles.link}>Show the code</Text></Pressable>
            )}
            {share && !share.ok ? <Text style={[styles.hint, { marginTop: 8, color: "#B4233C" }]}>{share.error}</Text> : null}
          </View>

          <View style={styles.card}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Text style={[styles.label, { flex: 1 }]}>On this Wi-Fi</Text>
              <Pressable android_disableSound accessibilityRole="button" onPress={() => void scan()} disabled={busy}><Text style={styles.link}>{busy ? "Looking…" : devices ? "Scan again" : "Scan"}</Text></Pressable>
            </View>
            {devices === null && !busy && !err ? <Text style={[styles.hint, { marginTop: 6 }]}>Looks for devices that answer on the Wi-Fi you are connected to. It takes about 10 seconds, only runs when you press Scan, and saves nothing. Phones often hide their names, so some show as unknown.</Text> : null}
            {err ? <Text style={[styles.hint, { marginTop: 6, color: "#B4233C" }]}>{err}</Text> : null}
            {devices && !devices.length ? <Text style={[styles.hint, { marginTop: 6 }]}>Nothing answered. Some Wi-Fi networks stop devices from seeing each other.</Text> : null}
            {(devices ?? []).map((d) => (
              <View key={d.ip} style={styles.row}>
                <MaterialIcons name={d.router ? "router" : d.me ? "smartphone" : "devices-other"} size={22} color="#77736D" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.value} numberOfLines={1}>{deviceTitle(d)}</Text>
                  <Text style={styles.hint} numberOfLines={1}>{deviceNote(d)}</Text>
                </View>
                {d.diablo && onConnect ? <Pressable android_disableSound accessibilityRole="button" onPress={onConnect}><Text style={styles.link}>Connect</Text></Pressable> : null}
              </View>
            ))}
            {devices && devices.length ? <Text style={[styles.hint, { marginTop: 8 }]}>{devices.length} found. Brands and exact models are not available: Android hides other devices' hardware addresses.</Text> : null}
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
  row: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 8 },
  label: { color: "#1F1D1B", fontSize: 15, fontWeight: "600" },
  value: { color: "#1F1D1B", fontSize: 14 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18 },
  link: { color: "#A31621", fontSize: 14, fontWeight: "600" },
});
