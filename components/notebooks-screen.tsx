import { MaterialIcons } from "@expo/vector-icons";
import { appAlert } from "@/lib/app-alert";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { NAV_PAD } from "@/constants/nav";
import { LOOK } from "@/constants/look";
import { SheetFrame, TextEntry } from "@/components/note-sheet";
import type { NoteItem } from "@/shared/backup";
import { addNotebook, allTags, deleteNotebook, hasShortcut, notebookCounts, renameNotebook, setDefaultNotebook, setStack, stacked, toggleShortcut, type NbState } from "@/shared/notebooks";

type Act = null | { kind: "new" } | { kind: "menu"; id: string } | { kind: "rename"; id: string } | { kind: "stack"; id: string };

/** Notebooks (grouped into stacks) and Tags. */
export function NotebooksScreen({ notes, nb, onNb, onDeleteNotebook, onOpenNotebook, onOpenTag }: { notes: NoteItem[]; nb: NbState; onNb: (s: NbState) => void; onDeleteNotebook: (id: string) => void; onOpenNotebook: (id: string) => void; onOpenTag: (tag: string) => void }) {
  const [seg, setSeg] = useState<"books" | "tags">("books");
  const [act, setAct] = useState<Act>(null);
  const counts = notebookCounts(notes, nb);
  const tags = allTags(notes);
  const target = act && "id" in act ? nb.notebooks.find((n) => n.id === act.id) : undefined;

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.segs}>
        {(["books", "tags"] as const).map((s) => (
          <Pressable key={s} android_disableSound accessibilityRole="tab" accessibilityState={{ selected: seg === s }} onPress={() => setSeg(s)} style={[styles.seg, seg === s && { backgroundColor: LOOK.accent }]}>
            <Text style={[styles.segText, seg === s && { color: "#FFFFFF" }]}>{s === "books" ? "Notebooks" : "Tags"}</Text>
          </Pressable>
        ))}
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: NAV_PAD + 120 }}>
        {seg === "books" ? (
          <>
            <Pressable android_disableSound accessibilityRole="button" onPress={() => setAct({ kind: "new" })} style={styles.row}>
              <MaterialIcons name="add" size={22} color={LOOK.accent} />
              <Text style={[styles.name, { color: LOOK.accent }]}>New notebook</Text>
            </Pressable>
            {stacked(nb).map((g) => (
              <View key={g.stack ?? "_"}>
                {g.stack ? <Text style={styles.stack}>{g.stack.toUpperCase()}</Text> : null}
                {g.notebooks.map((b) => (
                  <View key={b.id} style={styles.row}>
                    <Pressable android_disableSound accessibilityRole="button" onPress={() => onOpenNotebook(b.id)} style={styles.rowMain}>
                      <MaterialIcons name="book" size={22} color={LOOK.soft} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.name}>{b.name}</Text>
                        <Text style={styles.hint}>{counts[b.id] ?? 0} note{counts[b.id] === 1 ? "" : "s"}{b.id === nb.defaultId ? " · where new notes go" : ""}</Text>
                      </View>
                      {hasShortcut(nb, "notebook", b.id) ? <MaterialIcons name="star" size={18} color={LOOK.accent} /> : null}
                    </Pressable>
                    <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Options for ${b.name}`} onPress={() => setAct({ kind: "menu", id: b.id })} style={styles.dots}>
                      <MaterialIcons name="more-vert" size={22} color={LOOK.soft} />
                    </Pressable>
                  </View>
                ))}
              </View>
            ))}
          </>
        ) : tags.length ? (
          tags.map((t) => (
            <View key={t.tag} style={styles.row}>
              <Pressable android_disableSound accessibilityRole="button" onPress={() => onOpenTag(t.tag)} style={styles.rowMain}>
                <MaterialIcons name="label-outline" size={22} color={LOOK.soft} />
                <Text style={[styles.name, { flex: 1 }]}>{t.tag}</Text>
                <Text style={styles.hint}>{t.count}</Text>
              </Pressable>
              <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Star tag ${t.tag}`} onPress={() => onNb(toggleShortcut(nb, "tag", t.tag))} style={styles.dots}>
                <MaterialIcons name={hasShortcut(nb, "tag", t.tag) ? "star" : "star-outline"} size={22} color={hasShortcut(nb, "tag", t.tag) ? LOOK.accent : LOOK.soft} />
              </Pressable>
            </View>
          ))
        ) : (
          <Text style={[styles.hint, { marginTop: 24, textAlign: "center" }]}>No tags yet. Open a note and tap “Add tag”.</Text>
        )}
      </ScrollView>

      {act?.kind === "new" ? (
        <SheetFrame title="New notebook" onClose={() => setAct(null)}>
          <TextEntry placeholder="Notebook name" button="Create" onSubmit={(v) => (onNb(addNotebook(nb, v).state), setAct(null))} />
        </SheetFrame>
      ) : null}
      {act?.kind === "rename" && target ? (
        <SheetFrame title="Rename notebook" onClose={() => setAct(null)}>
          <TextEntry placeholder="Notebook name" button="Save" initial={target.name} onSubmit={(v) => (onNb(renameNotebook(nb, target.id, v)), setAct(null))} />
        </SheetFrame>
      ) : null}
      {act?.kind === "stack" && target ? (
        <SheetFrame title="Put in a stack" onClose={() => setAct(null)}>
          <Text style={styles.hint}>A stack groups notebooks, like “Work” or “Home”. Leave it empty to take it out of its stack.</Text>
          <TextEntry placeholder="Stack name" button="Save" initial={target.stack ?? ""} onSubmit={(v) => (onNb(setStack(nb, target.id, v)), setAct(null))} />
        </SheetFrame>
      ) : null}
      {act?.kind === "menu" && target ? (
        <SheetFrame title={target.name} onClose={() => setAct(null)}>
          {[
            { icon: "edit", label: "Rename", run: () => setAct({ kind: "rename", id: target.id }) },
            { icon: "folder-open", label: "Put in a stack", run: () => setAct({ kind: "stack", id: target.id }) },
            ...(target.id === nb.defaultId ? [] : [{ icon: "check-circle", label: "New notes go here", run: () => (onNb(setDefaultNotebook(nb, target.id)), setAct(null)) }]),
            { icon: hasShortcut(nb, "notebook", target.id) ? "star" : "star-outline", label: hasShortcut(nb, "notebook", target.id) ? "Remove from shortcuts" : "Add to shortcuts", run: () => (onNb(toggleShortcut(nb, "notebook", target.id)), setAct(null)) },
            ...(target.id === nb.defaultId
              ? []
              : [
                  {
                    icon: "delete-outline",
                    label: "Delete notebook",
                    run: () => {
                      setAct(null);
                      appAlert("Delete notebook?", `The notes in “${target.name}” are not deleted. They move to ${nb.notebooks.find((n) => n.id === nb.defaultId)?.name ?? "your main notebook"}.`, [
                        { text: "Cancel", style: "cancel" },
                        { text: "Delete", style: "destructive", onPress: () => (onNb(deleteNotebook(nb, target.id)), onDeleteNotebook(target.id)) },
                      ]);
                    },
                  },
                ]),
          ].map((a) => (
            <Pressable key={a.label} android_disableSound accessibilityRole="button" onPress={a.run} style={styles.row}>
              <MaterialIcons name={a.icon as never} size={22} color={a.label === "Delete notebook" ? LOOK.danger : LOOK.soft} />
              <Text style={[styles.name, a.label === "Delete notebook" && { color: LOOK.danger }]}>{a.label}</Text>
            </Pressable>
          ))}
        </SheetFrame>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  segs: { flexDirection: "row", gap: 8, paddingVertical: 8 },
  seg: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, flex: 1, justifyContent: "center", minHeight: 40 },
  segText: { color: LOOK.ink, fontSize: 14, fontWeight: "600" },
  stack: { color: LOOK.muted, fontSize: 13, fontWeight: "600", letterSpacing: 1, paddingTop: 16 },
  row: { alignItems: "center", borderTopColor: LOOK.line, borderTopWidth: 1, flexDirection: "row", gap: 12, minHeight: 56 },
  rowMain: { alignItems: "center", flex: 1, flexDirection: "row", gap: 12, minHeight: 56 },
  dots: { alignItems: "center", height: 44, justifyContent: "center", width: 44 },
  name: { color: LOOK.ink, fontSize: 16 },
  hint: { color: LOOK.muted, fontSize: 12, lineHeight: 18 },
});
