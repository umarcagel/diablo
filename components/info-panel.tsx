import { ScreenFade } from "@/components/screen-fade";
import { MaterialIcons } from "@expo/vector-icons";
import { SCREEN_PANEL } from "@/constants/screen";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import type { InfoSection } from "@/shared/whats-new";

/** A simple page of headed paragraphs, used for What's new and the Tester guide. */
export function InfoPanel({ eyebrow, title, sections, onClose }: { eyebrow: string; title: string; sections: InfoSection[]; onClose: () => void }) {
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Close ${title}`} onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
      <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Close ${title}`} onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={styles.title}>{title}</Text>
          </View>
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: 24 }} style={{ flex: 1 }}>
          {sections.map((s) => (
            <View key={s.heading} style={{ marginTop: 12 }}>
              <Text style={styles.heading}>{s.heading}</Text>
              {s.lines.map((l, i) => (
                <Text key={i} style={styles.line} selectable>{l}</Text>
              ))}
            </View>
          ))}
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
  eyebrow: { color: "#A31621", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 22 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  heading: { color: "#1F1D1B", fontSize: 15, fontWeight: "700" },
  line: { color: "#4A4743", fontSize: 14, lineHeight: 21, marginTop: 4 },
});
