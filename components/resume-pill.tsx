import { StyleSheet, Text, View } from "react-native";

import { Press as Pressable } from "@/components/press";
import { LOOK } from "@/constants/look";

/** "Continued where you stopped" with a way back to the top. Shows for a few seconds. */
export function ResumePill({ show, onStartOver, bottom = 96 }: { show: boolean; onStartOver: () => void; bottom?: number }) {
  if (!show) return null;
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom }]}>
      <View style={styles.pill}>
        <Text style={styles.text}>Continued where you stopped</Text>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Start from the top" hitSlop={8} onPress={onStartOver}>
          <Text style={styles.link}>Start over</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", left: 0, position: "absolute", right: 0 },
  pill: { alignItems: "center", backgroundColor: LOOK.ink, borderRadius: 999, flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  text: { color: LOOK.card, fontSize: 13 },
  link: { color: LOOK.mark, fontSize: 13, fontWeight: "700" },
});
