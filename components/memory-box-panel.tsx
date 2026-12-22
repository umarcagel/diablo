import { useEffect, useState } from "react";
import { MaterialIcons } from "@expo/vector-icons";
import { StyleSheet, Switch, Text, TextInput, View } from "react-native";

import { Press as Pressable } from "@/components/press";
import { readBackupFile, saveTextFile } from "@/lib/backup-file";
import { autoBackupOn, checkMemory, lastBackup, lockMemory, restoreMemory, rememberPassword, runAutoBackup, setAutoBackup } from "@/lib/memory-box";
import { todayName } from "@/shared/memory-box";

/** Back up and restore everything Diablo knows: one file, locked with a password. */
export function MemoryBoxPanel() {
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const same = show || pw === again;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [auto, setAuto] = useState(false);
  const [last, setLast] = useState(0);
  useEffect(() => { void autoBackupOn().then(setAuto); void lastBackup().then(setLast); }, []);

  const save = async () => {
    setBusy(true); setNote("Locking everything…");
    try {
      if (!same) { setNote("The two passwords are different. Type them again, or tap the eye to see what you typed."); return; }
      const r = await lockMemory(pw);
      if (!r.ok) { setNote(r.error); return; }
      // Check right away that this password opens what was just made.
      const c = await checkMemory(pw, r.blob);
      if (!c.ok) { setNote("The backup did not open with that password, so it was not saved. Please try again."); return; }
      await rememberPassword(pw);
      setAuto(true);
      void runAutoBackup(true).then(() => lastBackup().then(setLast));
      const s = await saveTextFile(todayName(), r.blob);
      setNote(s.ok ? `Saved “${s.name}”. A copy also goes to your PC and other phone every day. Checked: it opens with your password. Keep the password safe: nobody can recover it.` : s.reason || "Not saved.");
    } finally { setBusy(false); }
  };
  const restore = async () => {
    if (pw.length < 8) { setNote("Type the password you used for the backup first."); return; }
    setBusy(true); setNote("Opening…");
    try {
      const f = await readBackupFile();
      if (!f.ok) { setNote(f.reason); return; }
      const r = await restoreMemory(pw, f.text);
      setNote(r.ok ? `Restored ${r.count} thing${r.count === 1 ? "" : "s"} from ${r.from}. Close Diablo and open it again to finish.` : r.error);
    } finally { setBusy(false); }
  };

  const test = async () => {
    if (pw.length < 8) { setNote("Type the password you want to test first."); return; }
    setBusy(true); setNote("Opening…");
    try {
      const f = await readBackupFile();
      if (!f.ok) { setNote(f.reason); return; }
      const r = await checkMemory(pw, f.text);
      setNote(r.ok ? `Opens correctly with this password (backup from ${r.from}). Nothing was changed.` : r.error);
    } finally { setBusy(false); }
  };

  return (
    <View>
      <Text style={styles.section}>Everything Diablo knows</Text>
      <Text style={styles.body}>One locked file with everything Diablo has learned about you and your work: its knowledge, habits, lessons, notes, chats and settings. Use it to move to a new phone, or to get everything back after losing one.</Text>
      <View style={{ justifyContent: "center" }}>
        <TextInput value={pw} onChangeText={setPw} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} placeholder="Password (8 or more characters)" placeholderTextColor="#77736D" style={[styles.input, { paddingRight: 36 }]} accessibilityLabel="Backup password" />
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={show ? "Hide password" : "Show password"} onPress={() => setShow((v) => !v)} style={{ alignItems: "center", height: 44, justifyContent: "center", position: "absolute", right: 2, width: 44 }}>
          <MaterialIcons name={show ? "visibility-off" : "visibility"} size={22} color="#77736D" />
        </Pressable>
      </View>
      {show ? null : <TextInput value={again} onChangeText={setAgain} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="Type it again" placeholderTextColor="#77736D" style={[styles.input, { marginTop: 8 }]} accessibilityLabel="Backup password again" />}
      {!show && again.length > 0 && pw !== again ? <Text style={[styles.note, { color: "#B4233C", marginTop: 6 }]}>Not the same yet.</Text> : null}
      <Pressable android_disableSound accessibilityRole="button" disabled={busy || pw.length < 8 || !same} onPress={() => void save()} style={[styles.primary, (busy || pw.length < 8 || !same) && { opacity: 0.5 }]}>
        <Text style={styles.primaryText}>Lock and save to a file</Text>
      </Pressable>
      <Pressable android_disableSound accessibilityRole="button" disabled={busy} onPress={() => void restore()} style={styles.secondary}>
        <Text style={styles.secondaryText}>Restore from a file</Text>
      </Pressable>
      <Pressable android_disableSound accessibilityRole="button" disabled={busy} onPress={() => void test()} style={{ alignItems: "center", paddingVertical: 10 }}>
        <Text style={[styles.body, { color: "#A31621" }]}>Test a backup file (changes nothing)</Text>
      </Pressable>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 12, marginTop: 14 }}>
        <Text style={[styles.body, { flex: 1 }]}>Send a fresh locked copy to my PC and other phone every day{last ? ` (last: ${new Date(last).toLocaleDateString()})` : ""}. Your password is kept on this phone, in Android's protected storage, so this can happen by itself.</Text>
        <Switch accessibilityLabel="Daily automatic backup" value={auto} onValueChange={(v) => { setAuto(v); void setAutoBackup(v); }} />
      </View>
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { color: "#A31621", fontSize: 13, fontWeight: "700", letterSpacing: 1, marginBottom: 8, marginTop: 20, textTransform: "uppercase" },
  body: { color: "#77736D", fontSize: 14, lineHeight: 21 },
  note: { color: "#2E9E5B", fontSize: 13, lineHeight: 19, marginTop: 12 },
  input: { backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, color: "#1F1D1B", fontSize: 15, marginTop: 12, paddingHorizontal: 14, paddingVertical: 12 },
  primary: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, marginTop: 10, paddingVertical: 14 },
  primaryText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  secondary: { alignItems: "center", backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 999, borderWidth: 1, marginTop: 8, paddingVertical: 12 },
  secondaryText: { color: "#A31621", fontSize: 14, fontWeight: "600" },
});
