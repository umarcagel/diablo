import { useEffect, useState } from "react";
import { StyleSheet, Switch, Text, View } from "react-native";

import { canSendOut, loadShare, receiveLessons, setShare, type ShareState } from "@/lib/lesson-share";

/** Two small switches: take in lessons from other Diablos, and share this Diablo's lessons (never your data). */
export function SharePanel() {
  const [s, setS] = useState<ShareState | null>(null);
  useEffect(() => { void loadShare().then(setS); }, []);
  if (!s) return null;
  const flip = async (part: { receive?: boolean; send?: boolean }) => {
    setS(await setShare(part));
    if (part.receive) void receiveLessons(true).then(() => loadShare().then(setS));
  };
  return (
    <View>
      <Text style={styles.section}>Learning together</Text>
      <Text style={styles.body}>Diablos around the world can teach each other better ways of understanding requests, like “wake me at 6”. Only the way of saying it is shared, never your data, names, times or anything from your life. A lesson is used only after several separate Diablos agree and this phone has tested it.</Text>
      <View style={styles.row}>
        <Text style={[styles.body, { flex: 1 }]}>Learn from other Diablos{s.got ? ` (${s.got} learned so far)` : ""}</Text>
        <Switch accessibilityLabel="Learn from other Diablos" value={s.receive} onValueChange={(v) => void flip({ receive: v })} />
      </View>
      <View style={styles.row}>
        <Text style={[styles.body, { flex: 1 }]}>Share what this Diablo learns{!canSendOut() ? " (waiting for the sharing key to be added to this version)" : s.sentCount ? ` (${s.sentCount} shared)` : ""}</Text>
        <Switch accessibilityLabel="Share what this Diablo learns" value={s.send} onValueChange={(v) => void flip({ send: v })} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { color: "#A31621", fontSize: 13, fontWeight: "700", letterSpacing: 1, marginBottom: 8, marginTop: 20, textTransform: "uppercase" },
  body: { color: "#77736D", fontSize: 14, lineHeight: 21 },
  row: { alignItems: "center", flexDirection: "row", gap: 12, marginTop: 14 },
});
