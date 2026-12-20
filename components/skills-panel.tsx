import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Switch, Text, View } from "react-native";

import { Press as Pressable } from "@/components/press";
import type { Routine } from "@/shared/brain/routines";
import { loadRoutines, saveRoutines } from "@/lib/brain-routines";
import { loadShortcuts } from "@/lib/learned";

/** What Diablo taught itself to do: routines (switch off or delete) and how many phrasings it learned. */
export function SkillsPanel() {
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [own, setOwn] = useState(0);
  const [others, setOthers] = useState(0);
  const load = useCallback(async () => {
    setRoutines(await loadRoutines());
    const s = (await loadShortcuts()).filter((x) => x.active);
    setOwn(s.filter((x) => !x.shared).length); setOthers(s.filter((x) => x.shared).length);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const change = async (next: Routine[]) => { setRoutines(next); await saveRoutines(next); };
  return (
    <View>
      <Text style={styles.section}>What Diablo taught itself</Text>
      <Text style={styles.body}>
        {own + others === 0 ? "No learned phrasings yet." : `${own} way${own === 1 ? "" : "s"} of saying things learned from you${others ? `, ${others} from other Diablos` : ""}.`}
        {routines.length ? "" : " When you do the same few things in a row on several days, Diablo offers to save them as a routine here."}
      </Text>
      {routines.map((r) => (
        <View key={r.name} style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{r.name}{r.off ? " (paused)" : ""}</Text>
            <Text style={styles.body}>{r.steps.join(" → ")}</Text>
          </View>
          <Switch accessibilityLabel={`${r.name} on or off`} value={!r.off} onValueChange={(v) => void change(routines.map((x) => (x.name === r.name ? { ...x, off: !v } : x)))} />
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Delete ${r.name}`} onPress={() => void change(routines.filter((x) => x.name !== r.name))} style={styles.del}>
            <Text style={styles.delText}>✕</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { color: "#A31621", fontSize: 13, fontWeight: "700", letterSpacing: 1, marginBottom: 8, marginTop: 20, textTransform: "uppercase" },
  body: { color: "#77736D", fontSize: 14, lineHeight: 21 },
  name: { color: "#1F1D1B", fontSize: 15, fontWeight: "600" },
  row: { alignItems: "center", flexDirection: "row", gap: 12, marginTop: 12 },
  del: { alignItems: "center", height: 36, justifyContent: "center", width: 36 },
  delText: { color: "#77736D", fontSize: 16 },
});
