import { MaterialIcons } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import { useMemo, useState } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from "react-native";

import { NAV_PAD } from "@/constants/nav";
import { planRename, type RenameOptions } from "@/shared/files";

type IconName = ComponentProps<typeof MaterialIcons>["name"];

export type MoreItem = { icon: IconName; label: string; onPress: () => void };

/** The ⋮ menu of the Files screen. */
export function MoreMenu({ items, onClose }: { items: MoreItem[]; onClose: () => void }) {
  return (
    <View style={styles.menuWrap}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close menu" onPress={onClose} style={StyleSheet.absoluteFill} />
      <View style={styles.menu}>
        {items.map((m) => (
          <Pressable
            key={m.label}
            accessibilityRole="button"
            onPress={() => {
              onClose();
              m.onPress();
            }}
            style={styles.menuRow}
          >
            <MaterialIcons name={m.icon} size={22} color="#77736D" />
            <Text style={styles.menuText}>{m.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** A simple full-panel text editor for .txt, .md and similar files. */
export function TextEditor({ name, initial, onSave, onClose }: { name: string; initial: string; onSave: (text: string) => string | null; onClose: () => void }) {
  const [text, setText] = useState(initial);
  const [msg, setMsg] = useState("");
  const dirty = text !== initial;
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
    <KeyboardAvoidingView behavior="padding" style={[styles.full, { flex: 1, position: "relative", paddingBottom: NAV_PAD }]}>
      <View style={styles.editHead}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.round}>
          <MaterialIcons name="arrow-back" size={22} color="#1F1D1B" />
        </Pressable>
        <Text numberOfLines={1} style={styles.editTitle}>{name}{dirty ? " •" : ""}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            const e = onSave(text);
            setMsg(e ?? "Saved.");
          }}
          style={[styles.save, !dirty && { opacity: 0.5 }]}
        >
          <Text style={styles.saveText}>Save</Text>
        </Pressable>
      </View>
      <TextInput multiline value={text} onChangeText={setText} textAlignVertical="top" style={styles.editor} autoCorrect={false} />
      {msg ? <Text style={styles.hint}>{msg}</Text> : null}
    </KeyboardAvoidingView>
    </Modal>
  );
}

/** Renames the selected files in one go, with a live preview. */
export function BatchRename({
  items,
  folderNames,
  onApply,
  onClose,
}: {
  items: { path: string; name: string; modified?: number }[];
  folderNames: string[];
  onApply: (o: RenameOptions) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"pattern" | "replace">("pattern");
  const [pattern, setPattern] = useState("File {n}");
  const [find, setFind] = useState("");
  const [rep, setRep] = useState("");
  const [start, setStart] = useState("1");
  const [pad, setPad] = useState("0");
  const opts: RenameOptions = { mode, pattern, find, replace: rep, start: Number(start) || 0, pad: Math.min(6, Math.max(0, Number(pad) || 0)) };
  const plan = useMemo(() => planRename(items, opts, folderNames), [items, mode, pattern, find, rep, start, pad, folderNames]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = plan.filter((p) => p.ok).length;
  return (
    <View style={styles.wrap}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={StyleSheet.absoluteFill} />
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Rename {items.length} files</Text>
        <View style={{ flexDirection: "row", gap: 8, marginVertical: 8 }}>
          <Pressable accessibilityRole="button" onPress={() => setMode("pattern")} style={[styles.chip, mode === "pattern" && styles.chipOn]}>
            <Text style={mode === "pattern" ? styles.chipTextOn : styles.chipText}>New pattern</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setMode("replace")} style={[styles.chip, mode === "replace" && styles.chipOn]}>
            <Text style={mode === "replace" ? styles.chipTextOn : styles.chipText}>Find and replace</Text>
          </Pressable>
        </View>
        {mode === "pattern" ? (
          <>
            <TextInput value={pattern} onChangeText={setPattern} placeholder="Holiday {n}" style={styles.input} />
            <Text style={styles.hint}>{"{n}"} = number · {"{name}"} = old name · {"{date}"} = date changed. The ending (.jpg, .pdf…) stays.</Text>
            <View style={{ flexDirection: "row", gap: 12 }}>
              <TextInput value={start} onChangeText={setStart} keyboardType="number-pad" placeholder="Start at" style={[styles.input, { flex: 1 }]} />
              <TextInput value={pad} onChangeText={setPad} keyboardType="number-pad" placeholder="Digits (3 = 001)" style={[styles.input, { flex: 1 }]} />
            </View>
          </>
        ) : (
          <>
            <TextInput value={find} onChangeText={setFind} placeholder="Find" style={styles.input} />
            <TextInput value={rep} onChangeText={setRep} placeholder="Replace with" style={styles.input} />
          </>
        )}
        <Text style={[styles.hint, { marginTop: 8 }]}>Preview</Text>
        <ScrollView style={{ maxHeight: 150 }}>
          {plan.slice(0, 8).map((p) => (
            <Text key={p.path} numberOfLines={1} style={[styles.hint, !p.ok && { color: "#A19D96" }]}>{p.from} → {p.ok ? p.to : p.why}</Text>
          ))}
          {plan.length > 8 ? <Text style={styles.hint}>…and {plan.length - 8} more</Text> : null}
        </ScrollView>
        <View style={{ flexDirection: "row", gap: 12, justifyContent: "flex-end", marginTop: 12 }}>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.chip}>
            <Text style={styles.chipText}>Cancel</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={!ready} onPress={() => onApply(opts)} style={[styles.primary, !ready && { opacity: 0.5 }]}>
            <Text style={styles.primaryText}>Rename {ready}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "center", padding: 24 },
  menuWrap: { ...StyleSheet.absoluteFillObject, alignItems: "flex-end", paddingRight: 14, paddingTop: 96 },
  menu: { backgroundColor: "#FFFFFF", borderRadius: 16, elevation: 8, paddingVertical: 6, width: 250 },
  menuRow: { alignItems: "center", flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  menuText: { color: "#1F1D1B", fontSize: 15 },
  full: { ...StyleSheet.absoluteFillObject, backgroundColor: "#FFFFFF", padding: 16, paddingTop: 16 + (StatusBar.currentHeight ?? 24) },
  editHead: { alignItems: "center", flexDirection: "row", gap: 12, marginBottom: 8 },
  round: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  editTitle: { color: "#1F1D1B", flex: 1, fontFamily: "serif", fontSize: 20 },
  save: { backgroundColor: "#A31621", borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10 },
  saveText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  editor: { backgroundColor: "#F9F8F5", borderRadius: 16, color: "#1F1D1B", flex: 1, fontSize: 15, lineHeight: 22, padding: 14 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18, marginTop: 6 },
  card: { backgroundColor: "#FFFFFF", borderRadius: 16, elevation: 6, padding: 18 },
  cardTitle: { color: "#1F1D1B", fontFamily: "serif", fontSize: 20 },
  input: { backgroundColor: "#F9F8F5", borderRadius: 12, color: "#1F1D1B", fontSize: 15, marginTop: 8, paddingHorizontal: 12, paddingVertical: 8 },
  chip: { backgroundColor: "#F9F8F5", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipOn: { backgroundColor: "#A31621" },
  chipText: { color: "#1F1D1B", fontSize: 12, fontWeight: "600" },
  chipTextOn: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  primary: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10 },
  primaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
});
