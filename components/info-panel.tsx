import { MaterialIcons } from "@expo/vector-icons";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import type { InfoSection } from "@/shared/whats-new";

/** A simple page of headed paragraphs, used for What's new and the Tester guide. */
export function InfoPanel({ eyebrow, title, sections, onClose }: { eyebrow: string; title: string; sections: InfoSection[]; onClose: () => void }) {
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Close ${title}`} onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>{eyebrow}</Text>
            <Text style={styles.title}>{title}</Text>
          </View>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Close ${title}`} onPress={onClose} style={styles.close}>
            <MaterialIcons name="close" size={22} color="#B3202A" />
          </Pressable>
        </View>
        <ScrollView style={{ maxHeight: 520 }}>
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
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 28, borderTopRightRadius: 28, bottom: 0, elevation: 14, left: 0, padding: 22, paddingBottom: 32, position: "absolute", right: 0 },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 4 },
  eyebrow: { color: "#9B1C26", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 26, marginTop: 2 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  heading: { color: "#2E1A1C", fontSize: 15, fontWeight: "700" },
  line: { color: "#4A3C3E", fontSize: 14, lineHeight: 21, marginTop: 4 },
});
