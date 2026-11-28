import { MaterialIcons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { backupApps, fileChecksum, fileProperties, folderSize, installedApps, wifiStart, wifiStatus, wifiStop, type FileProps, type InstalledApp, type WifiStatus } from "@/lib/files-api";
import { backupSummary, totalAppBytes, visibleApps } from "@/shared/app-backup";
import { toggleIn } from "@/shared/files";
import { formatBytes } from "@/shared/phone-format";

/** Share the phone's files with a computer browser on the same Wi-Fi or hotspot. */
export function WifiSharePanel({ onClose, onNeedAccess }: { onClose: () => void; onNeedAccess: () => void }) {
  const [st, setSt] = useState<WifiStatus>(() => wifiStatus());
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const t = setInterval(() => setSt(wifiStatus()), 3000);
    return () => clearInterval(t);
  }, []);
  const start = () => {
    const r = wifiStart();
    if (!r.ok) {
      setMsg(r.error ?? "It could not start.");
      if (r.needsAccess) onNeedAccess();
      return;
    }
    setMsg("");
    setSt(r.status ?? wifiStatus());
  };
  const stop = () => {
    wifiStop();
    setSt({ running: false });
  };
  return (
    <View style={styles.full}>
      <View style={styles.head}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.round}>
          <MaterialIcons name="arrow-back" size={22} color="#2E1A1C" />
        </Pressable>
        <Text style={styles.title}>Share files over Wi-Fi</Text>
      </View>
      {st.running ? (
        <View style={{ gap: 12 }}>
          <Text style={styles.hint}>On your computer, open a web browser and type this address:</Text>
          {(st.urls ?? []).length ? (
            (st.urls ?? []).map((u) => (
              <Text key={u} selectable style={styles.url}>{u}</Text>
            ))
          ) : (
            <Text style={[styles.hint, { color: "#9B1C26" }]}>This phone is not on a Wi-Fi network yet. Connect to Wi-Fi, or switch on your hotspot and connect the computer to it.</Text>
          )}
          <Text style={styles.hint}>Then type this PIN:</Text>
          <Text selectable style={styles.pin}>{st.pin}</Text>
          <Text style={styles.hint}>Keep Diablo’s notification on. Sharing stops by itself after 30 minutes with no use. Only use it on a network you trust, and stop it when you are done.</Text>
          <Pressable accessibilityRole="button" onPress={stop} style={styles.primary}>
            <Text style={styles.primaryText}>Stop sharing</Text>
          </Pressable>
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          <Text style={styles.value}>See and manage this phone’s files from your computer.</Text>
          <Text style={styles.hint}>Both devices must be on the same Wi-Fi, or the computer can join this phone’s hotspot. You can browse, preview, download, upload, make folders and rename. Deleting moves files to the recycle folder, where they stay for 30 days.</Text>
          <Pressable accessibilityRole="button" onPress={start} style={styles.primary}>
            <Text style={styles.primaryText}>Start sharing</Text>
          </Pressable>
        </View>
      )}
      {msg ? <Text style={[styles.hint, { color: "#9B1C26", marginTop: 10 }]}>{msg}</Text> : null}
    </View>
  );
}

const when = (ms: number) => (ms ? new Date(ms).toLocaleString() : "unknown");
const length = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Everything about one file or folder, with a checksum to prove a file is unchanged. */
export function DetailsSheet({ path, onClose }: { path: string; onClose: () => void }) {
  const r = fileProperties(path);
  const p: FileProps | undefined = r.props;
  const [sum, setSum] = useState<{ sha256?: string; md5?: string; error?: string } | null>(null);
  const [working, setWorking] = useState(false);
  const [size, setSize] = useState<string | null>(null);
  const rows: [string, string][] = [];
  if (p) {
    rows.push(["Location", "/" + p.path.split("/").slice(0, -1).join("/")]);
    rows.push([p.dir ? "Contains" : "Size", p.dir ? `${p.items ?? 0} items` : `${formatBytes(p.size)} (${p.size.toLocaleString()} bytes)`]);
    rows.push(["Changed", when(p.modified)]);
    if (p.mime) rows.push(["Type", p.mime]);
    if (p.width && p.height) rows.push(["Dimensions", `${p.width} × ${p.height}`]);
    if (p.durationMs) rows.push(["Length", length(p.durationMs)]);
    rows.push(["Can edit", p.writable ? "Yes" : "No"]);
  }
  const calc = async () => {
    setWorking(true);
    if (p?.dir) {
      const s = await folderSize(path);
      setSize(s ? `${formatBytes(s.bytes)} in ${s.files.toLocaleString()} files${s.partial ? " (some folders could not be read)" : ""}` : "Could not work it out.");
    } else {
      const c = await fileChecksum(path);
      setSum(c.ok ? c : { error: c.error ?? "It could not be read." });
    }
    setWorking(false);
  };
  return (
    <View style={styles.promptWrap}>
      <View style={styles.promptCard}>
        <Text numberOfLines={2} style={styles.value}>{p?.name ?? "Details"}</Text>
        {!p ? <Text style={styles.hint}>{r.error ?? "No details."}</Text> : null}
        {rows.map(([k, v]) => (
          <View key={k} style={{ marginTop: 8 }}>
            <Text style={styles.fine}>{k}</Text>
            <Text selectable style={styles.value}>{v}</Text>
          </View>
        ))}
        {p ? (
          <View style={{ marginTop: 12 }}>
            {size ? <Text selectable style={styles.value}>{size}</Text> : null}
            {sum?.sha256 ? (
              <>
                <Text style={styles.fine}>SHA-256</Text>
                <Text selectable style={styles.mono}>{sum.sha256}</Text>
                <Text style={[styles.fine, { marginTop: 6 }]}>MD5</Text>
                <Text selectable style={styles.mono}>{sum.md5}</Text>
              </>
            ) : null}
            {sum?.error ? <Text style={[styles.hint, { color: "#9B1C26" }]}>{sum.error}</Text> : null}
            {!size && !sum?.sha256 ? (
              <Pressable accessibilityRole="button" onPress={() => void calc()} disabled={working} style={styles.secondary}>
                <Text style={styles.secondaryText}>{working ? "Working…" : p.dir ? "Work out total size" : "Work out checksum"}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        <Pressable accessibilityRole="button" onPress={onClose} style={[styles.primary, { marginTop: 14 }]}>
          <Text style={styles.primaryText}>Close</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Pick installed apps and save a copy of their install files in "Diablo app backups". */
export function BackupPage({ onOpenFolder }: { onOpenFolder: (folder: string) => void }) {
  const [apps, setApps] = useState<InstalledApp[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [showSystem, setShowSystem] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; folder: string } | null>(null);
  useEffect(() => {
    void installedApps().then(setApps);
  }, []);
  if (!apps) return <Text style={[styles.hint, { textAlign: "center", marginTop: 30 }]}>Looking at your apps…</Text>;
  const list = visibleApps(apps, showSystem, q);
  const run = async () => {
    setBusy(true);
    const r = await backupApps(chosen);
    setBusy(false);
    if (!r.ok || !r.result) return setResult({ text: r.error ?? "It did not work.", folder: "" });
    const parts = r.result.done.filter((d) => d.parts > 1).length;
    setResult({ text: backupSummary(r.result.done.length, r.result.failed.length, parts), folder: r.result.folder });
    setChosen([]);
  };
  return (
    <View style={{ flex: 1 }}>
      <Text style={styles.hint}>Saves each app’s install file (APK) in the “Diablo app backups” folder. This keeps the app itself, not its chats, logins or game progress.</Text>
      <View style={styles.searchRow}>
        <TextInput value={q} onChangeText={setQ} placeholder="Find an app" placeholderTextColor="#A89597" style={styles.search} />
        <Pressable accessibilityRole="button" onPress={() => setShowSystem(!showSystem)} style={[styles.chip, showSystem && styles.chipOn]}>
          <Text style={showSystem ? styles.chipTextOn : styles.chipText}>Built-in apps</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => setChosen(chosen.length === list.length ? [] : list.map((a) => a.package))} style={styles.chip}>
          <Text style={styles.chipText}>{chosen.length === list.length && list.length ? "None" : "All"}</Text>
        </Pressable>
      </View>
      {result ? (
        <View style={styles.card}>
          <Text style={styles.value}>{result.text}</Text>
          {result.folder ? (
            <Pressable accessibilityRole="button" onPress={() => onOpenFolder(result.folder)} style={styles.secondary}>
              <Text style={styles.secondaryText}>Open the backup folder</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <FlatList
        data={list}
        keyExtractor={(a) => a.package}
        style={{ flex: 1 }}
        renderItem={({ item: a }) => {
          const on = chosen.includes(a.package);
          return (
            <Pressable accessibilityRole="button" onPress={() => setChosen(toggleIn(chosen, a.package))} style={styles.appRow}>
              <MaterialIcons name={on ? "check-box" : "check-box-outline-blank"} size={24} color={on ? "#9B1C26" : "#A89597"} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={styles.value}>{a.label}</Text>
                <Text numberOfLines={1} style={styles.fine}>{a.version || "—"} · {formatBytes(a.bytes)}{a.parts > 1 ? ` · ${a.parts} parts` : ""}</Text>
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={<Text style={[styles.hint, { textAlign: "center", marginTop: 20 }]}>No apps found.</Text>}
      />
      {chosen.length ? (
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void run()} style={[styles.primary, busy && { opacity: 0.6 }]}>
          <Text style={styles.primaryText}>{busy ? "Copying…" : `Back up ${chosen.length} app${chosen.length === 1 ? "" : "s"} (${formatBytes(totalAppBytes(apps, chosen))})`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  full: { ...StyleSheet.absoluteFillObject, backgroundColor: "#FFFFFF", borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 16 },
  head: { alignItems: "center", flexDirection: "row", gap: 10, marginBottom: 14 },
  round: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 22 },
  value: { color: "#2E1A1C", fontSize: 15 },
  hint: { color: "#7A6568", fontSize: 13, lineHeight: 19 },
  fine: { color: "#7A6568", fontSize: 12 },
  mono: { color: "#2E1A1C", fontFamily: "monospace", fontSize: 11 },
  url: { color: "#9B1C26", fontSize: 22, fontWeight: "700" },
  pin: { color: "#2E1A1C", fontSize: 40, fontWeight: "700", letterSpacing: 8 },
  primary: { alignItems: "center", backgroundColor: "#9B1C26", borderRadius: 999, marginTop: 6, paddingVertical: 12 },
  primaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  secondary: { alignItems: "center", borderColor: "#E6D9DA", borderRadius: 999, borderWidth: 1, marginTop: 6, paddingVertical: 11 },
  secondaryText: { color: "#2E1A1C", fontSize: 14, fontWeight: "600" },
  promptWrap: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.35)", borderTopLeftRadius: 28, borderTopRightRadius: 28, justifyContent: "center", padding: 24 },
  promptCard: { backgroundColor: "#FFFFFF", borderRadius: 20, elevation: 6, padding: 18 },
  card: { backgroundColor: "#FBF7F7", borderRadius: 16, gap: 8, marginVertical: 8, padding: 14 },
  searchRow: { alignItems: "center", flexDirection: "row", gap: 6, marginVertical: 8 },
  search: { backgroundColor: "#F9F8F5", borderRadius: 999, color: "#2E1A1C", flex: 1, fontSize: 13, paddingHorizontal: 12, paddingVertical: 8 },
  chip: { backgroundColor: "#F9F8F5", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipOn: { backgroundColor: "#9B1C26" },
  chipText: { color: "#2E1A1C", fontSize: 12, fontWeight: "600" },
  chipTextOn: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  appRow: { alignItems: "center", flexDirection: "row", gap: 12, minHeight: 52, paddingVertical: 6 },
});
