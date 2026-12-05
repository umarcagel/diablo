import { useEffect, useState } from "react";
import { StyleSheet, Switch, Text, View } from "react-native";

import { Press as Pressable } from "@/components/press";
import { SheetFrame } from "@/components/note-sheet";
import { LOOK } from "@/constants/look";
import { setChatSize, useChatSize } from "@/lib/chat-prefs";
import { resumeEnabled, setResumeEnabled } from "@/lib/position";
import { CHAT_SIZES, LINE, sizeOf } from "@/shared/chat-prefs";

export function TextSizeSheet({ onClose }: { onClose: () => void }) {
  const size = useChatSize();
  const px = sizeOf(size);
  const [resume, setResume] = useState(true);
  useEffect(() => {
    void resumeEnabled().then(setResume);
  }, []);
  return (
    <SheetFrame title="Text size" onClose={onClose}>
      <Text style={[styles.sample, { fontSize: px.reply, lineHeight: Math.round(px.reply * LINE) }]}>This is how Diablo's replies will look.</Text>
      <View style={styles.row}>
        {CHAT_SIZES.map((s) => (
          <Pressable key={s.id} android_disableSound accessibilityRole="button" accessibilityState={{ selected: s.id === size }} onPress={() => setChatSize(s.id)} style={[styles.chip, s.id === size && { backgroundColor: LOOK.accent }]}>
            <Text style={[styles.chipText, s.id === size && { color: LOOK.card }]}>{s.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.switchRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.switchTitle}>Remember where I stopped</Text>
          <Text style={styles.switchHint}>Files, notes and lists reopen where you left them.</Text>
        </View>
        <Switch value={resume} onValueChange={(v) => (setResume(v), void setResumeEnabled(v))} trackColor={{ true: LOOK.accent }} />
      </View>
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  sample: { color: LOOK.ink, fontFamily: LOOK.serif, marginVertical: 12 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 },
  chip: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, justifyContent: "center", minHeight: 44, paddingHorizontal: 16 },
  switchRow: { alignItems: "center", borderTopColor: LOOK.line, borderTopWidth: 1, flexDirection: "row", gap: 12, marginTop: 12, paddingTop: 12 },
  switchTitle: { color: LOOK.ink, fontSize: 15, fontWeight: "600" },
  switchHint: { color: LOOK.muted, fontSize: 13, marginTop: 2 },
  chipText: { color: LOOK.ink, fontSize: 14, fontWeight: "600" },
});
