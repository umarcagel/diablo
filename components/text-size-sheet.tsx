import { StyleSheet, Text, View } from "react-native";

import { Press as Pressable } from "@/components/press";
import { SheetFrame } from "@/components/note-sheet";
import { LOOK } from "@/constants/look";
import { setChatSize, useChatSize } from "@/lib/chat-prefs";
import { CHAT_SIZES, LINE, sizeOf } from "@/shared/chat-prefs";

export function TextSizeSheet({ onClose }: { onClose: () => void }) {
  const size = useChatSize();
  const px = sizeOf(size);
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
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  sample: { color: LOOK.ink, fontFamily: LOOK.serif, marginVertical: 12 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 },
  chip: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, justifyContent: "center", minHeight: 44, paddingHorizontal: 16 },
  chipText: { color: LOOK.ink, fontSize: 14, fontWeight: "600" },
});
