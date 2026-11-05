import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";

import type { DiabloSettings } from "@/lib/settings";
import { nativeAlarm } from "@/lib/alarm-native";
import { isIndexEnabled, setIndexEnabled } from "@/lib/phone-control";
import { setSuggestions, suggestionsOn } from "@/lib/suggest";
import { describeIndex } from "@/shared/phone-format";
import { SKILLS } from "@/shared/skills";

type PermNative = {
  hasAllFiles?(): boolean;
  openAllFilesSettings?(): void;
  canWriteSettings?(): boolean;
  openWriteSettings?(): void;
  hasUsageAccess?(): boolean;
  openUsageAccess?(): void;
  hasDndAccess?(): boolean;
  openDndAccess?(): void;
};

const PERMS: { key: string; label: string; why: string; has: keyof PermNative; open: keyof PermNative }[] = [
  { key: "files", label: "File access", why: "Lets Diablo find and organise your files. On Samsung it is under “All files access”.", has: "hasAllFiles", open: "openAllFilesSettings" },
  { key: "write", label: "Change settings", why: "Lets Diablo change brightness and the screen timeout.", has: "canWriteSettings", open: "openWriteSettings" },
  { key: "usage", label: "Usage access", why: "Lets the Device Guardian see screen time, storage and data use per app.", has: "hasUsageAccess", open: "openUsageAccess" },
  { key: "notif", label: "Notification access", why: "Lets the Device Guardian count notifications per app. It never reads what they say. If greyed out: App info > ⋮ > Allow restricted settings.", has: "hasNotificationAccess", open: "openNotificationAccess" },
  { key: "dnd", label: "Do not disturb control", why: "Lets Diablo change do not disturb and the ringer volume.", has: "hasDndAccess", open: "openDndAccess" },
];

function usePerms() {
  const [state, setState] = useState<Record<string, boolean | null>>({});
  const refresh = useCallback(() => {
    const n = nativeAlarm() as unknown as PermNative | null;
    const next: Record<string, boolean | null> = {};
    for (const p of PERMS) {
      try {
        next[p.key] = n?.[p.has] ? Boolean((n[p.has] as () => boolean)()) : null;
      } catch {
        next[p.key] = null;
      }
    }
    setState(next);
  }, []);
  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener("change", (s) => s === "active" && refresh());
    return () => sub.remove();
  }, [refresh]);
  return state;
}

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

  const perms = usePerms();
  const [indexOn, setIndexOn] = useState(true);
  const [indexText, setIndexText] = useState("");
  const [tipsOn, setTipsOn] = useState(true);
  useEffect(() => {
    void isIndexEnabled().then(setIndexOn);
    void suggestionsOn().then(setTipsOn);
    const read = () => {
      try {
        const n = nativeAlarm() as unknown as { indexStatus?: () => string } | null;
        if (n?.indexStatus) setIndexText(describeIndex(JSON.parse(n.indexStatus())));
      } catch {
        /* status is a nicety */
      }
    };
    read();
    const t = setInterval(read, 5000);
    return () => clearInterval(t);
  }, []);
  const openPerm = (open: keyof PermNative) => {
    try {
      const n = nativeAlarm() as unknown as PermNative | null;
      (n?.[open] as (() => void) | undefined)?.call(n);
    } catch {
      /* nothing more to do: the card text explains where to look */
    }
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close skills" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>SKILLS</Text>
            <Text style={styles.title}>What Diablo can do</Text>
          </View>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close skills" onPress={onClose} style={styles.close}>
            <MaterialIcons name="close" size={22} color="#B3202A" />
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
          <View style={styles.card}>
            <Text style={styles.name}>Permissions</Text>
            <Text style={styles.hint}>Android keeps these in a special list, not in the normal permission screen. Tap to open the right page, switch Diablo AI on, then come back.</Text>
            {PERMS.map((p) => (
              <View key={p.key} style={[styles.row, { marginTop: 12 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{p.label}{perms[p.key] ? "  ✓" : ""}</Text>
                  <Text style={styles.hint}>{p.why}</Text>
                </View>
                {perms[p.key] ? (
                  <Text style={styles.hint}>Allowed</Text>
                ) : (
                  <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Allow ${p.label}`} onPress={() => openPerm(p.open)} style={styles.allow}>
                    <Text style={styles.allowText}>Allow</Text>
                  </Pressable>
                )}
              </View>
            ))}
          </View>
          <View style={styles.card}>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>Smart file index</Text>
                <Text style={styles.hint}>Lets Diablo find files by what is written inside documents, PDFs and photos. Everything is read on this phone and never sent anywhere. Pauses when the battery is low.</Text>
              </View>
              <Switch
                accessibilityLabel="Smart file index"
                value={indexOn}
                onValueChange={(v) => {
                  setIndexOn(v);
                  void setIndexEnabled(v);
                }}
              />
            </View>
            {indexOn && indexText ? <Text style={styles.meta}>{indexText}</Text> : null}
          </View>
          <View style={styles.card}>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>Gentle suggestions</Text>
                <Text style={styles.hint}>A rare message when storage is almost full or Downloads is full of old files. It only suggests; nothing is ever removed without your approval.</Text>
              </View>
              <Switch accessibilityLabel="Gentle suggestions" value={tipsOn} onValueChange={(v) => { setTipsOn(v); void setSuggestions(v); }} />
            </View>
          </View>
          <View style={{ height: 24 }} />
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 28, borderTopRightRadius: 28, bottom: 0, elevation: 14, left: 0, maxHeight: "88%", padding: 22, paddingBottom: 12, position: "absolute", right: 0 },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 12 },
  eyebrow: { color: "#9B1C26", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 26, marginTop: 2 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  body: { color: "#7A6568", fontSize: 14, lineHeight: 21 },
  card: { backgroundColor: "#F9F8F5", borderColor: "#E6D3D3", borderRadius: 18, borderWidth: 1, marginTop: 12, padding: 14 },
  row: { alignItems: "center", flexDirection: "row", gap: 12 },
  name: { color: "#231113", fontSize: 16, fontWeight: "700" },
  hint: { color: "#7A6568", fontSize: 13, lineHeight: 19, marginTop: 2 },
  allow: { backgroundColor: "#A31621", borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 },
  allowText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  meta: { color: "#7A6568", fontSize: 12, lineHeight: 18, marginTop: 8 },
});
