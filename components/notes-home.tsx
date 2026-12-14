import { MaterialIcons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { NAV_PAD } from "@/constants/nav";
import { LOOK } from "@/constants/look";
import type { NoteItem } from "@/shared/backup";
import { snippetOf } from "@/shared/note-format";
import { allTags, recentNotes, suggestedNotes, type NbState } from "@/shared/notebooks";
import { noteTitle, visibleNotes } from "@/shared/notes";

/** The first Notes screen: a scratch pad, your shortcuts, recent and pinned notes, and tags. */
export function NotesHome({ notes, nb, onScratch, onSaveScratch, onOpen, onOpenNotebook, onOpenTag }: { notes: NoteItem[]; nb: NbState; onScratch: (text: string) => void; onSaveScratch: (text: string) => void; onOpen: (id: string) => void; onOpenNotebook: (id: string) => void; onOpenTag: (tag: string) => void }) {
  const [pad, setPad] = useState(nb.scratch);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const type = (v: string) => {
    setPad(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => onScratch(v), 700);
  };
  const live = visibleNotes(notes);
  const byId = new Map(live.map((n) => [n.id, n]));
  const recent = recentNotes(notes, 5);
  const suggested = suggestedNotes(notes, new Date(), 3);
  const pinned = live.filter((n) => n.pinned).slice(0, 5);
  const tags = allTags(notes).slice(0, 12);
  const shortcuts = nb.shortcuts.flatMap((s) => {
    if (s.kind === "note") return byId.has(s.ref) ? [{ key: `n${s.ref}`, icon: "description", label: noteTitle(byId.get(s.ref)!), run: () => onOpen(s.ref) }] : [];
    if (s.kind === "notebook") {
      const b = nb.notebooks.find((x) => x.id === s.ref);
      return b ? [{ key: `b${s.ref}`, icon: "book", label: b.name, run: () => onOpenNotebook(s.ref) }] : [];
    }
    return [{ key: `t${s.ref}`, icon: "label-outline", label: s.ref, run: () => onOpenTag(s.ref) }];
  });

  const list = (title: string, items: NoteItem[], hint?: string) =>
    items.length ? (
      <View style={{ marginTop: 20 }}>
        <Text style={styles.head}>{title}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
        {items.map((n) => (
          <Pressable key={n.id} android_disableSound accessibilityRole="button" onPress={() => onOpen(n.id)} style={styles.note}>
            <Text style={styles.noteTitle} numberOfLines={1}>{noteTitle(n)}</Text>
            <Text style={styles.noteBody} numberOfLines={2}>{n.locked ? "Locked" : snippetOf(n)}</Text>
          </Pressable>
        ))}
      </View>
    ) : null;

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: NAV_PAD + 120 }}>
      <Text style={styles.head}>SCRATCH PAD</Text>
      <View style={styles.pad}>
        <TextInput value={pad} onChangeText={type} placeholder="Jot something down quickly…" placeholderTextColor={LOOK.faint} multiline style={styles.padInput} maxLength={5000} textAlignVertical="top" />
        {pad.trim() ? (
          <View style={styles.padBtns}>
            <Pressable android_disableSound accessibilityRole="button" onPress={() => (onSaveScratch(pad), setPad(""))} style={styles.chip}>
              <Text style={styles.chipText}>Save as note</Text>
            </Pressable>
            <Pressable android_disableSound accessibilityRole="button" onPress={() => (setPad(""), onScratch(""))} style={styles.chip}>
              <Text style={styles.chipText}>Clear</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {shortcuts.length ? (
        <View style={{ marginTop: 20 }}>
          <Text style={styles.head}>SHORTCUTS</Text>
          {shortcuts.map((s) => (
            <Pressable key={s.key} android_disableSound accessibilityRole="button" onPress={s.run} style={styles.short}>
              <MaterialIcons name={s.icon as never} size={20} color={LOOK.accent} />
              <Text style={styles.noteTitle} numberOfLines={1}>{s.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {list("RECENT", recent)}
      {list("SUGGESTED", suggested, "Notes you have not touched in a while")}
      {list("PINNED", pinned)}

      {tags.length ? (
        <View style={{ marginTop: 20 }}>
          <Text style={styles.head}>TAGS</Text>
          <View style={styles.tags}>
            {tags.map((t) => (
              <Pressable key={t.tag} android_disableSound accessibilityRole="button" onPress={() => onOpenTag(t.tag)} style={styles.chip}>
                <Text style={styles.chipText}>{t.tag}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
      {!live.length ? (
        <View style={{ alignItems: "center", gap: 8, marginTop: 28 }}>
          <MaterialIcons name="edit-note" size={44} color={LOOK.faint} />
          <Text style={[styles.hint, { textAlign: "center" }]}>Your notes will show up here. Tap the + button to write one.</Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  head: { color: LOOK.muted, fontSize: 13, fontWeight: "600", letterSpacing: 1, paddingBottom: 4 },
  hint: { color: LOOK.muted, fontSize: 12, lineHeight: 18 },
  pad: { backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 16, borderWidth: 1, padding: 12 },
  padInput: { color: LOOK.ink, fontSize: 16, lineHeight: 23, minHeight: 72 },
  padBtns: { flexDirection: "row", gap: 8, marginTop: 8 },
  chip: { backgroundColor: LOOK.chip, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { color: LOOK.ink, fontSize: 13, fontWeight: "600" },
  note: { borderTopColor: LOOK.line, borderTopWidth: 1, gap: 2, paddingVertical: 12 },
  noteTitle: { color: LOOK.ink, fontSize: 16, fontWeight: "700" },
  noteBody: { color: LOOK.muted, fontSize: 14, lineHeight: 20 },
  short: { alignItems: "center", borderTopColor: LOOK.line, borderTopWidth: 1, flexDirection: "row", gap: 12, minHeight: 48 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
