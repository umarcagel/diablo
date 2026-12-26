import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Switch, Text, View } from "react-native";

import { Press as Pressable } from "@/components/press";
import { importSkills, shareSkills } from "@/lib/p2p";
import { addStarterSkills, loadSkills, saveSkills, storeSkills } from "@/lib/taught-skills";
import { doTexts, riskOf, type Skill } from "@/shared/taught-skills";

/** Skills Diablo learned from your other devices or made itself: switch off, allow (when it needs your yes) or delete. */
export function MySkills() {
  const [list, setList] = useState<Skill[]>([]);
  const load = useCallback(async () => setList(await loadSkills()), []);
  useEffect(() => { void load(); }, [load]);
  const [note, setNote] = useState("");
  const change = async (next: Skill[]) => { setList(next); await storeSkills(next); };
  return (
    <View style={styles.card}>
      <Text style={styles.name}>Skills Diablo learned or made</Text>
      <Text style={styles.hint}>Safe ones switch on by themselves and Diablo tells you in the chat. Ones that send, delete or call wait for your Allow.</Text>
      {!list.length ? <Text style={[styles.hint, { marginTop: 8 }]}>None yet. Say “teach yourself to …” and I will try.</Text> : null}
      {list.map((s) => {
        const waiting = riskOf(s) === "ask" && !s.allowed;
        return (
          <View key={s.id} style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{s.name}{s.off ? " (paused)" : waiting ? " (waiting for your yes)" : ""}</Text>
              <Text style={styles.hint}>Say “{s.say[0]}”. {doTexts(s.steps).slice(0, 3).join(" → ")}</Text>
            </View>
            {waiting ? (
              <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Allow ${s.name}`} onPress={() => void change(list.map((x) => (x.id === s.id ? { ...x, allowed: true, off: false } : x)))} style={styles.allow}>
                <Text style={styles.allowText}>Allow</Text>
              </Pressable>
            ) : (
              <Switch accessibilityLabel={`${s.name} on or off`} value={!s.off} onValueChange={(v) => void change(list.map((x) => (x.id === s.id ? { ...x, off: !v, fails: 0 } : x)))} />
            )}
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Delete ${s.name}`} onPress={() => { const next = list.filter((x) => x.id !== s.id); setList(next); void saveSkills(next); }} style={styles.del}>
              <Text style={styles.delText}>✕</Text>
            </Pressable>
          </View>
        );
      })}
      <View style={{ flexDirection: "row", gap: 12, marginTop: 12 }}>
        {list.length ? <Pressable android_disableSound accessibilityRole="button" onPress={() => void shareSkills().then(setNote)}><Text style={styles.link}>Share my skills</Text></Pressable> : null}
        <Pressable android_disableSound accessibilityRole="button" onPress={() => void addStarterSkills().then((t) => { setNote(t); void load(); })}><Text style={styles.link}>Add the starter skills</Text></Pressable>
        <Pressable android_disableSound accessibilityRole="button" onPress={() => void importSkills().then((t) => { setNote(t); void load(); })}><Text style={styles.link}>Import skills</Text></Pressable>
      </View>
      {note ? <Text style={[styles.hint, { marginTop: 8 }]}>{note}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, marginTop: 12, padding: 14 },
  name: { color: "#1F1D1B", fontSize: 15, fontWeight: "600" },
  hint: { color: "#77736D", fontSize: 14, lineHeight: 21 },
  row: { alignItems: "center", flexDirection: "row", gap: 12, marginTop: 12 },
  allow: { backgroundColor: "#A31621", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  allowText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  link: { color: "#A31621", fontSize: 14, fontWeight: "600" },
  del: { alignItems: "center", height: 36, justifyContent: "center", width: 36 },
  delText: { color: "#77736D", fontSize: 16 },
});
