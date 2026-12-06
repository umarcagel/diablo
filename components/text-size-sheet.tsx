import { useEffect, useState } from "react";
import { StyleSheet, Switch, Text, View } from "react-native";

import { Press as Pressable } from "@/components/press";
import { Sheet } from "@/components/sheet";
import { LOOK } from "@/constants/look";
import { setChatSize, useChatSize } from "@/lib/chat-prefs";
import { resumeEnabled, setResumeEnabled } from "@/lib/position";
import { CHAT_SIZES, LINE, sizeOf } from "@/shared/chat-prefs";

/** A compact picker: one slim row of sizes, a one-line sample and one switch. */
export function TextSizeSheet({ onClose }: { onClose: () => void }) {
  const size = useChatSize();
  const px = sizeOf(size);
  const [resume, setResume] = useState(true);
  useEffect(() => {
    void resumeEnabled().then(setResume);
  }, []);
  return (
    <Sheet visible title="Text size" onClose={onClose}>
      <View style={styles.row}>
        {CHAT_SIZES.map((s) => (
          <Pressable key={s.id} android_disableSound accessibilityRole="button" accessibilityState={{ selected: s.id === size }} onPress={() => setChatSize(s.id)} style={[styles.chip, s.id === size && { backgroundColor: LOOK.accent }]}>
            <Text numberOfLines={1} style={[styles.chipText, s.id === size && { color: LOOK.card }]}>{s.label}</Text>
          </Pressable>
        ))}
      </View>
      <Text numberOfLines={1} style={[styles.sample, { fontSize: px.reply, lineHeight: Math.round(px.reply * LINE) }]}>This is how replies look.</Text>
      <View style={styles.switchRow}>
        <Text style={styles.switchTitle}>Remember where I stopped</Text>
        <Switch value={resume} onValueChange={(v) => (setResume(v), void setResumeEnabled(v))} trackColor={{ true: LOOK.accent }} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 4, marginBottom: 8 },
  chip: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, flex: 1, justifyContent: "center", minHeight: 36, paddingHorizontal: 4 },
  chipText: { color: LOOK.ink, fontSize: 13, fontWeight: "600" },
  sample: { color: LOOK.ink, fontFamily: LOOK.serif, marginBottom: 8, paddingHorizontal: 4 },
  switchRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 4 },
  switchTitle: { color: LOOK.ink, flex: 1, fontSize: 14 },
});
