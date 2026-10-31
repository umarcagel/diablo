import { MaterialIcons } from "@expo/vector-icons";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";

import type { DiabloSettings } from "@/lib/settings";
import { SKILLS } from "@/shared/skills";

type Props = {
  settings: DiabloSettings;
  onSettingsChange: (next: DiabloSettings) => void;
  onClose: () => void;
};

/** Switch skills on or off. A skill only gets the tools it lists. */
export function SkillsPanel({ settings, onSettingsChange, onClose }: Props) {
  const toggle = (id: string, on: boolean) => {
    const set = new Set(settings.enabledSkills);
    if (on) set.add(id);
    else set.delete(id);
    onSettingsChange({ ...settings, enabledSkills: [...set] });
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close skills" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>SKILLS</Text>
            <Text style={styles.title}>What Diablo can do</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close skills" onPress={onClose} style={styles.close}>
            <MaterialIcons name="close" size={22} color="#C084FC" />
          </Pressable>
        </View>
        <ScrollView showsVerticalScrollIndicator={false}>
          <Text style={styles.body}>
            Each skill only gets the tools it lists. Switch a skill off and Diablo can no longer use those tools.
            Telling the time and doing sums are always available.
          </Text>
          {SKILLS.map((skill) => {
            const on = settings.enabledSkills.includes(skill.id);
            return (
              <View key={skill.id} style={styles.card}>
                <View style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{skill.name}</Text>
                    <Text style={styles.hint}>{skill.description}</Text>
                  </View>
                  <Switch
                    accessibilityLabel={`${skill.name} skill`}
                    value={on}
                    onValueChange={(v) => toggle(skill.id, v)}
                  />
                </View>
                <Text style={styles.meta}>
                  {skill.prerequisites} Tools: {skill.tools.length ? skill.tools.join(", ") : "none"}. Version {skill.version}.
                  {skill.confirmation === "ask-before-changes" ? " Asks before deleting." : ""}
                </Text>
              </View>
            );
          })}
          <View style={{ height: 24 }} />
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { backgroundColor: "#15101D", borderTopLeftRadius: 28, borderTopRightRadius: 28, bottom: 0, elevation: 14, left: 0, maxHeight: "88%", padding: 22, paddingBottom: 12, position: "absolute", right: 0 },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 12 },
  eyebrow: { color: "#A855F7", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#F6EEFF", fontSize: 24, fontWeight: "700", marginTop: 2 },
  close: { alignItems: "center", backgroundColor: "#0B0710", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  body: { color: "#B9A6C9", fontSize: 14, lineHeight: 21 },
  card: { backgroundColor: "#0B0710", borderColor: "#3B244A", borderRadius: 18, borderWidth: 1, marginTop: 12, padding: 14 },
  row: { alignItems: "center", flexDirection: "row", gap: 12 },
  name: { color: "#F6EEFF", fontSize: 16, fontWeight: "700" },
  hint: { color: "#B9A6C9", fontSize: 13, lineHeight: 19, marginTop: 2 },
  meta: { color: "#9A8AA9", fontSize: 12, lineHeight: 18, marginTop: 8 },
});
