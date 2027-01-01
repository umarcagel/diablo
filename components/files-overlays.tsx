import { MaterialIcons } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import { useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from "react-native";

import { Sheet, SheetGroup, SheetRow } from "@/components/sheet";
import { NAV_PAD } from "@/constants/nav";
import { appAlert } from "@/lib/app-alert";
import { emptyHistory, findAll, nextMatch, redo, remember, replaceAll, replaceAt, undo, type History } from "@/shared/text-edit";
import { planRename, type RenameOptions } from "@/shared/files";
import { themedLook, themedStyles, useFilesLook } from "@/lib/files-theme";

type IconName = ComponentProps<typeof MaterialIcons>["name"];

export type MoreItem = { icon: IconName; label: string; onPress: () => void };

/** The ⋮ menu of the Files screen. */
export function MoreMenu({ items, onClose }: { items: MoreItem[]; onClose: () => void }) {
  return (
    <Sheet visible onClose={onClose}>
      <SheetGroup>
        {items.map((m) => (
          <SheetRow
            key={m.label}
            icon={m.icon}
            label={m.label}
            danger={/^(delete|empty)\b/i.test(m.label)}
            onPress={() => {
              onClose();
              m.onPress();
            }}
          />
        ))}
      </SheetGroup>
    </Sheet>
  );
}

/** A full-panel text editor for .txt, .md and similar files: undo and redo, find and replace, and a warning before unsaved changes are lost. */
export function TextEditor({ name, initial, onSave, onClose }: { name: string; initial: string; onSave: (text: string) => string | null; onClose: () => void }) {
  const [text, setText] = useState(initial);
  const [msg, setMsg] = useState("");
  const [hist, setHist] = useState<History>(emptyHistory());
  const [finding, setFinding] = useState(false);
  const [q, setQ] = useState("");
  const [rep, setRep] = useState("");
  const [sel, setSel] = useState<{ start: number; end: number } | undefined>(undefined);
  const [cursor, setCursor] = useState(0);
  const lastPush = useRef(0);
  const dirty = text !== initial;
  const matches = useMemo(() => findAll(text, q), [text, q]);

  const edit = (next: string) => {
    // Typing is grouped: a new undo step starts after a short pause.
    const now = Date.now();
    if (now - lastPush.current > 700) setHist((h) => remember(h, text, next));
    lastPush.current = now;
    setSel(undefined);
    setText(next);
  };
  const change = (next: string) => {
    setHist((h) => remember(h, text, next));
    lastPush.current = 0;
    setSel(undefined);
    setText(next);
  };
  const save = () => {
    const e = onSave(text);
    setMsg(e ?? "Saved.");
    return e === null;
  };
  const close = () => {
    if (!dirty) return onClose();
    appAlert("Save your changes?", `“${name}” has changes that are not saved.`, [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: onClose },
      { text: "Save", onPress: () => { if (save()) onClose(); } },
    ]);
  };
  const next = () => {
    const at = nextMatch(matches, cursor);
    if (at === null) return setMsg("Not found.");
    setSel({ start: at, end: at + q.length });
    setCursor(at + Math.max(1, q.length));
    setMsg(`${matches.indexOf(at) + 1} of ${matches.length}`);
  };
  const replaceOne = () => {
    const at = matches.find((m) => m >= Math.max(0, cursor - q.length)) ?? matches[0];
    if (at === undefined) return setMsg("Not found.");
    change(replaceAt(text, at, q.length, rep));
    setCursor(at + rep.length);
    setMsg("Replaced one.");
  };
  const replaceEvery = () => {
    const r = replaceAll(text, q, rep);
    if (!r.count) return setMsg("Not found.");
    change(r.text);
    setMsg(`Replaced ${r.count}.`);
  };
  const doUndo = () => {
    const u = undo(hist, text);
    if (!u) return;
    setHist(u.history);
    setText(u.text);
    setSel(undefined);
  };
  const doRedo = () => {
    const r = redo(hist, text);
    if (!r) return;
    setHist(r.history);
    setText(r.text);
    setSel(undefined);
  };
  return (
    <Modal visible animationType="slide" onRequestClose={close}>
    <KeyboardAvoidingView behavior="padding" style={[styles.full, { flex: 1, position: "relative", paddingBottom: NAV_PAD }]}>
      <View style={styles.editHead}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={close} style={styles.round}>
          <MaterialIcons name="arrow-back" size={22} color="#1F1D1B" />
        </Pressable>
        <Text numberOfLines={1} style={styles.editTitle}>{name}{dirty ? " •" : ""}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Undo" disabled={!hist.past.length} onPress={doUndo} style={[styles.round, !hist.past.length && { opacity: 0.4 }]}>
          <MaterialIcons name="undo" size={22} color="#1F1D1B" />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Redo" disabled={!hist.future.length} onPress={doRedo} style={[styles.round, !hist.future.length && { opacity: 0.4 }]}>
          <MaterialIcons name="redo" size={22} color="#1F1D1B" />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Find and replace" onPress={() => setFinding(!finding)} style={[styles.round, finding && { backgroundColor: "#A31621" }]}>
          <MaterialIcons name="search" size={22} color={finding ? "#FFFFFF" : "#1F1D1B"} />
        </Pressable>
        <Pressable accessibilityRole="button" onPress={save} style={[styles.save, !dirty && { opacity: 0.5 }]}>
          <Text style={styles.saveText}>Save</Text>
        </Pressable>
      </View>
      {finding ? (
        <View style={styles.findBox}>
          <TextInput value={q} onChangeText={(v) => { setQ(v); setCursor(0); }} placeholder="Find" placeholderTextColor="#A19D96" autoCorrect={false} style={styles.findInput} />
          <TextInput value={rep} onChangeText={setRep} placeholder="Replace with" placeholderTextColor="#A19D96" autoCorrect={false} style={styles.findInput} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pressable accessibilityRole="button" onPress={next} style={styles.findBtn}><Text style={styles.findBtnText}>Next{q ? ` (${matches.length})` : ""}</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={replaceOne} style={styles.findBtn}><Text style={styles.findBtnText}>Replace</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={replaceEvery} style={styles.findBtn}><Text style={styles.findBtnText}>Replace all</Text></Pressable>
          </View>
        </View>
      ) : null}
      <TextInput multiline value={text} onChangeText={edit} selection={sel} textAlignVertical="top" style={styles.editor} autoCorrect={false} />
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
    <Sheet visible title={`Rename ${items.length} files`} onClose={onClose} maxHeight="90%">
      <View>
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
          {plan.slice(0, 300).map((p) => (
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
    </Sheet>
  );
}

const styles = themedStyles(StyleSheet.create({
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
  findBox: { backgroundColor: "#F9F8F5", borderRadius: 16, gap: 8, marginBottom: 8, padding: 12 },
  findInput: { backgroundColor: "#FFFFFF", borderRadius: 12, color: "#1F1D1B", fontSize: 15, paddingHorizontal: 12, paddingVertical: 8 },
  findBtn: { backgroundColor: "#FFFFFF", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  findBtnText: { color: "#1F1D1B", fontSize: 13, fontWeight: "600" },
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
}));
