import { MaterialIcons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { Animated, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { LIFT_HIGH, LOOK } from "@/constants/look";
import { NAV_PAD } from "@/constants/nav";
import { notebookCounts, stacked, type NbState } from "@/shared/notebooks";
import type { NoteItem } from "@/shared/backup";

/** A card that slides up over the Notes screens. Tapping outside closes it. */
export function SheetFrame({ title, onClose, children }: { title?: string; onClose: () => void; children: React.ReactNode }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(t, { toValue: 1, duration: 200, useNativeDriver: true }).start();
  }, [t]);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: t }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.backdrop} />
      </Animated.View>
      <Animated.View style={[styles.sheet, { opacity: t, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [32, 0] }) }] }]}>
        <View style={styles.grab} />
        {title ? <Text style={styles.title}>{title}</Text> : null}
        {children}
      </Animated.View>
    </View>
  );
}

/** Pick one notebook, grouped by stack. */
export function NotebookList({ nb, notes, current, onPick }: { nb: NbState; notes: NoteItem[]; current?: string; onPick: (id: string) => void }) {
  const counts = notebookCounts(notes, nb);
  return (
    <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
      {stacked(nb).map((g) => (
        <View key={g.stack ?? "_"}>
          {g.stack ? <Text style={styles.stack}>{g.stack}</Text> : null}
          {g.notebooks.map((b) => (
            <Pressable key={b.id} android_disableSound accessibilityRole="button" onPress={() => onPick(b.id)} style={styles.row}>
              <MaterialIcons name="book" size={22} color={b.id === current ? LOOK.accent : LOOK.soft} />
              <Text style={[styles.text, { flex: 1 }, b.id === current && { color: LOOK.accent, fontWeight: "700" }]}>{b.name}</Text>
              <Text style={styles.count}>{counts[b.id] ?? 0}</Text>
            </Pressable>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

/** One short line of text with a button, for names and tags. */
export function TextEntry({ placeholder, button, initial = "", onSubmit }: { placeholder: string; button: string; initial?: string; onSubmit: (v: string) => void }) {
  const [v, setV] = useState(initial);
  const go = () => v.trim() && onSubmit(v.trim());
  return (
    <View style={styles.entry}>
      <TextInput autoFocus value={v} onChangeText={setV} onSubmitEditing={go} placeholder={placeholder} placeholderTextColor={LOOK.faint} style={styles.input} maxLength={60} returnKeyType="done" />
      <Pressable android_disableSound accessibilityRole="button" onPress={go} style={[styles.btn, !v.trim() && { opacity: 0.4 }]}>
        <Text style={styles.btnText}>{button}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  sheet: { ...LIFT_HIGH, backgroundColor: LOOK.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, bottom: 0, left: 0, paddingBottom: NAV_PAD, paddingHorizontal: 20, paddingTop: 20, position: "absolute", right: 0 },
  grab: { alignSelf: "center", backgroundColor: LOOK.line, borderRadius: 999, height: 4, marginBottom: 12, width: 36 },
  title: { color: LOOK.muted, fontSize: 13, letterSpacing: 1, marginBottom: 4, textTransform: "uppercase" },
  stack: { color: LOOK.muted, fontSize: 12, fontWeight: "600", marginTop: 8 },
  row: { alignItems: "center", flexDirection: "row", gap: 12, minHeight: 48 },
  text: { color: LOOK.ink, fontSize: 16 },
  count: { color: LOOK.muted, fontSize: 13 },
  entry: { alignItems: "center", flexDirection: "row", gap: 8, marginVertical: 8 },
  input: { backgroundColor: LOOK.chip, borderRadius: 12, color: LOOK.ink, flex: 1, fontSize: 16, minHeight: 48, paddingHorizontal: 12 },
  btn: { alignItems: "center", backgroundColor: LOOK.accent, borderRadius: 999, justifyContent: "center", minHeight: 48, paddingHorizontal: 16 },
  btnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "600" },
});
