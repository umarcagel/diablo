import { MaterialIcons } from "@expo/vector-icons";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";

import { LOOK } from "@/constants/look";

export const GEMINI_KEY_URL = "https://aistudio.google.com/apikey";
export const OPENROUTER_KEY_URL = "https://openrouter.ai/keys";

export function openLink(url: string): void {
  Linking.openURL(url).catch(() => {
    /* no browser available: nothing more to do */
  });
}

/** Two buttons that open the pages where a free AI key is created. */
export function KeyLinks() {
  return (
    <View style={styles.row}>
      <Pressable android_disableSound accessibilityRole="link" accessibilityLabel="Get a Gemini API key" onPress={() => openLink(GEMINI_KEY_URL)} style={styles.pill}>
        <MaterialIcons name="open-in-new" size={15} color={LOOK.accent} />
        <Text style={styles.text}>Get a Gemini key</Text>
      </Pressable>
      <Pressable android_disableSound accessibilityRole="link" accessibilityLabel="Get an OpenRouter API key" onPress={() => openLink(OPENROUTER_KEY_URL)} style={styles.pill}>
        <MaterialIcons name="open-in-new" size={15} color={LOOK.accent} />
        <Text style={styles.text}>Get an OpenRouter key</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  pill: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, flexDirection: "row", gap: 6, paddingHorizontal: 14, paddingVertical: 10 },
  text: { color: LOOK.accent, fontSize: 14, fontWeight: "600" },
});
