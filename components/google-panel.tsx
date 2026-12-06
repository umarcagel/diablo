import { ScreenFade } from "@/components/screen-fade";
import { MaterialIcons } from "@expo/vector-icons";
import { SCREEN_PANEL } from "@/constants/screen";
import { useCallback, useEffect, useState } from "react";
import { Linking, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { saveHandoffToFolder } from "@/lib/chat-folder";
import { copyText } from "@/lib/clipboard";
import { disconnectGoogle, ensureToken, getGoogleConfig, googleCall, saveGoogleUrl } from "@/lib/google";
import { autoBackupOn, backupToDrive, lastBackupAt, setAutoBackup } from "@/lib/google-backup";
import { buildScript, isScriptUrl } from "@/shared/google-api";

const STEPS = [
  "Tap “Copy the script” below.",
  "Open script.google.com, sign in, tap New project, delete the sample code, paste, and tap Save.",
  "Tap Deploy → New deployment → choose Web app. Set “Execute as” to Me and “Who has access” to Anyone. Tap Deploy.",
  "Tap Authorize access and pick your account. If Google says it has not verified the app, tap Advanced → Go to project → Allow. This is your own script.",
  "Copy the Web app address it shows, paste it here, and tap Save and test.",
];

export function GooglePanel({ onClose }: { onClose: () => void }) {
  const [connected, setConnected] = useState(false);
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(false);
  const [last, setLast] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setConnected(Boolean(await getGoogleConfig()));
    setAuto(await autoBackupOn());
    setLast(await lastBackupAt());
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  const copyScript = async () => {
    const token = await ensureToken();
    await copyText(buildScript(token));
    setStatus("Script copied. Now follow the steps.");
  };

  const saveAndTest = async () => {
    if (!isScriptUrl(url)) {
      setStatus("That does not look like a Web app address. It should start with https://script.google.com/macros/s/ and end with /exec.");
      return;
    }
    setBusy(true);
    try {
      await ensureToken();
      await saveGoogleUrl(url);
      const r = await googleCall("ping", {}, 45000);
      if (r.ok) {
        setStatus(`Connected${typeof r.data.email === "string" && r.data.email ? ` as ${r.data.email}` : ""}.`);
        setUrl("");
      } else setStatus(r.error);
    } finally {
      setBusy(false);
      void reload();
    }
  };

  const backupNow = async () => {
    setBusy(true);
    setStatus("Backing up…");
    const r = await backupToDrive();
    setStatus(r.ok ? `Backed up ${r.messages} messages to the Drive folder “Diablo backups”.` : r.reason);
    setBusy(false);
    void reload();
  };

  const handoff = async () => {
    setBusy(true);
    const r = await saveHandoffToFolder();
    setStatus(r.ok ? `Saved the hand-off pack (${r.messages} messages) in your chat folder.` : r.reason);
    setBusy(false);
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
            <Text numberOfLines={1} style={styles.title}>Google & backups</Text>
          </View>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {status ? <Text style={styles.status}>{status}</Text> : null}

          <Text style={styles.section}>Connect Google</Text>
          <Text style={styles.hint}>
            Diablo uses a small script that lives in your own Google account, so it can work with your Drive, Docs and Sheets without any Google developer setup. The script is protected by a secret made on this phone. Keep the Web app address private.
          </Text>
          {connected ? (
            <Text style={[styles.hint, { marginTop: 8 }]}>✓ Connected. Switch on “Google Drive, Docs & Sheets” in Skills so Diablo can use it.</Text>
          ) : null}
          {STEPS.map((s, i) => (
            <Text key={i} style={styles.step}>
              {i + 1}. {s}
            </Text>
          ))}
          <Pressable android_disableSound accessibilityRole="button" onPress={() => void copyScript()} style={[styles.primary, { marginTop: 10 }]}>
            <Text style={styles.primaryText}>Copy the script</Text>
          </Pressable>
          <Pressable android_disableSound accessibilityRole="button" onPress={() => void Linking.openURL("https://script.google.com/home/start")} style={[styles.secondary, { marginTop: 10 }]}>
            <Text style={styles.secondaryText}>Open script.google.com</Text>
          </Pressable>
          <TextInput
            accessibilityLabel="Web app address"
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setUrl}
            placeholder="Paste the Web app address"
            placeholderTextColor="#85817B"
            style={styles.input}
            value={url}
          />
          <Pressable android_disableSound accessibilityRole="button" disabled={busy} onPress={() => void saveAndTest()} style={[styles.primary, busy && { opacity: 0.5 }]}>
            <Text style={styles.primaryText}>Save and test</Text>
          </Pressable>
          {connected ? (
            <Pressable
              android_disableSound
              accessibilityRole="button"
              onPress={() => void disconnectGoogle().then(reload).then(() => setStatus("Disconnected. You can also remove the script's deployment in Apps Script."))}
              style={[styles.secondary, { marginTop: 10 }]}
            >
              <Text style={styles.secondaryText}>Disconnect Google</Text>
            </Pressable>
          ) : null}

          <Text style={styles.section}>Backups</Text>
          <Text style={styles.hint}>
            Saves your chats, memories, notes and tasks to a Drive folder called “Diablo backups”: a full backup file plus a hand-off pack another AI can read.{last ? ` Last backup: ${last.slice(0, 16).replace("T", " ")}.` : ""}
          </Text>
          <View style={styles.switchRow}>
            <Text style={[styles.hint, { flex: 1 }]}>Back up automatically once a day when Diablo is opened</Text>
            <Switch
              accessibilityLabel="Automatic Google Drive backup"
              disabled={!connected}
              value={auto}
              onValueChange={(v) => {
                setAuto(v);
                void setAutoBackup(v);
              }}
            />
          </View>
          <Pressable android_disableSound accessibilityRole="button" disabled={busy || !connected} onPress={() => void backupNow()} style={[styles.primary, (busy || !connected) && { opacity: 0.5 }]}>
            <Text style={styles.primaryText}>Back up to Google Drive now</Text>
          </Pressable>

          <Text style={styles.section}>Hand-off pack</Text>
          <Text style={styles.hint}>
            Writes four files into your chat folder: a README, an index of every day, all messages as one line each (chats.jsonl), and what Diablo remembers. Give them to any AI so it can understand your history.
          </Text>
          <Pressable android_disableSound accessibilityRole="button" disabled={busy} onPress={() => void handoff()} style={[styles.secondary, { marginTop: 10 }]}>
            <Text style={styles.secondaryText}>Save the hand-off pack to my chat folder</Text>
          </Pressable>
          <View style={{ height: 24 }} />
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
  eyebrow: { color: "#77736D", fontSize: 11, fontWeight: "600", letterSpacing: 1 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 22 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  status: { backgroundColor: "#F0EEE9", borderRadius: 12, color: "#1F1D1B", fontSize: 14, lineHeight: 20, marginBottom: 6, padding: 12 },
  section: { color: "#1F1D1B", fontFamily: "serif", fontSize: 20, marginTop: 20 },
  hint: { color: "#4A4743", fontSize: 14, lineHeight: 21, marginTop: 6 },
  step: { color: "#4A4743", fontSize: 14, lineHeight: 21, marginTop: 6 },
  input: { backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, color: "#1F1D1B", fontSize: 14, marginBottom: 10, marginTop: 12, padding: 12 },
  switchRow: { alignItems: "center", flexDirection: "row", gap: 12, marginBottom: 10, marginTop: 10 },
  primary: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, paddingVertical: 14 },
  primaryText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  secondary: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 999, paddingVertical: 14 },
  secondaryText: { color: "#1F1D1B", fontSize: 15, fontWeight: "600" },
});
