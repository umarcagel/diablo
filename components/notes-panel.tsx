import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from "react-native";

import { copyText } from "@/lib/clipboard";
import { notesChanged, onNotesChanged } from "@/lib/notes-events";
import { syncNotesNow } from "@/lib/notes-autosync";
import { lastNotesSync, notesSyncEnabled, setNotesSync, syncStatusLine } from "@/lib/notes-sync";
import { addNote, binNote, kv, loadNotes, unbinNote, updateNote } from "@/lib/storage";
import type { NoteItem } from "@/shared/backup";
import { binNotes, noteTitle, searchNotesIn, visibleNotes } from "@/shared/notes";

type View_ = { page: "list" } | { page: "bin" } | { page: "edit"; id: string | null };

const day = (iso?: string) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "";
};

export function NotesPanel({ onClose }: { onClose: () => void }) {
  const { height } = useWindowDimensions();
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [view, setView] = useState<View_>({ page: "list" });
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [syncOn, setSyncOn] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const refresh = useCallback(async () => {
    setNotes(await loadNotes(kv));
    setSyncOn(await notesSyncEnabled(kv));
    setStatus(syncStatusLine(await lastNotesSync(kv)));
  }, []);
  useEffect(() => {
    void refresh();
    return onNotesChanged(() => void refresh());
  }, [refresh]);

  const syncNow = async () => {
    setSyncing(true);
    await syncNotesNow().catch(() => null);
    setSyncing(false);
    await refresh();
  };

  const shown = query.trim() ? searchNotesIn(notes, query, 50) : visibleNotes(notes);
  const bin = binNotes(notes);

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close notes" onPress={onClose} style={styles.backdrop} />
      <View style={[styles.panel, { height: Math.round(height * 0.88) }]}>
        {view.page === "edit" ? (
          <Editor
            note={notes.find((n) => n.id === view.id) ?? null}
            onDone={() => {
              setView({ page: "list" });
              void refresh();
            }}
          />
        ) : (
          <>
            <View style={styles.header}>
              <View>
                <Text style={styles.eyebrow}>{view.page === "bin" ? "RECYCLE BIN" : "YOUR NOTES"}</Text>
                <Text style={styles.title}>{view.page === "bin" ? "Deleted notes" : "Notes"}</Text>
              </View>
              <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close notes" onPress={onClose} style={styles.close}>
                <MaterialIcons name="close" size={22} color="#B3202A" />
              </Pressable>
            </View>

            {view.page === "list" ? (
              <>
                <View style={styles.syncRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.value}>Keep in Google Drive</Text>
                    <Text style={styles.hint}>{syncOn ? status : "Off. Notes stay on this phone only."}</Text>
                  </View>
                  {syncOn ? (
                    <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Sync now" disabled={syncing} onPress={() => void syncNow()} style={styles.chip}>
                      <Text style={styles.chipText}>{syncing ? "Syncing…" : "Sync now"}</Text>
                    </Pressable>
                  ) : null}
                  <Switch
                    value={syncOn}
                    onValueChange={(v) => {
                      setSyncOn(v);
                      void setNotesSync(kv, v).then(() => (v ? syncNow() : refresh()));
                    }}
                    trackColor={{ true: "#B3202A", false: "#D9CFCF" }}
                  />
                </View>
                <TextInput value={query} onChangeText={setQuery} placeholder="Search notes" placeholderTextColor="#9A8A8C" style={styles.search} />
                <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
                  {shown.length === 0 ? <Text style={[styles.hint, { marginTop: 14 }]}>{query.trim() ? "No notes match." : "No notes yet. Tap New note, or tell Diablo: “note down …”."}</Text> : null}
                  {shown.map((n) => (
                    <Pressable key={n.id} android_disableSound accessibilityRole="button" onPress={() => setView({ page: "edit", id: n.id })} style={styles.card}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cardTitle} numberOfLines={1}>{noteTitle(n)}</Text>
                        {n.text.trim() ? <Text style={styles.cardBody} numberOfLines={2}>{n.text}</Text> : null}
                      </View>
                      <View style={{ alignItems: "flex-end", gap: 4 }}>
                        {n.pinned ? <MaterialIcons name="push-pin" size={16} color="#B3202A" /> : null}
                        <Text style={styles.hint}>{day(n.updatedAt ?? n.createdAt)}</Text>
                      </View>
                    </Pressable>
                  ))}
                </ScrollView>
                <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
                  <Pressable android_disableSound accessibilityRole="button" onPress={() => setView({ page: "edit", id: null })} style={[styles.btn, { flex: 2, backgroundColor: "#B3202A" }]}>
                    <Text style={[styles.btnText, { color: "#FFFFFF" }]}>New note</Text>
                  </Pressable>
                  <Pressable android_disableSound accessibilityRole="button" onPress={() => setView({ page: "bin" })} style={[styles.btn, { flex: 1 }]}>
                    <Text style={styles.btnText}>{bin.length ? `Bin (${bin.length})` : "Bin"}</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <Text style={styles.hint}>Deleted notes stay here for 30 days, then they are erased for good.</Text>
                <ScrollView style={{ flex: 1 }}>
                  {bin.length === 0 ? <Text style={[styles.hint, { marginTop: 14 }]}>The bin is empty.</Text> : null}
                  {bin.map((n) => (
                    <View key={n.id} style={styles.card}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cardTitle} numberOfLines={1}>{noteTitle(n)}</Text>
                        <Text style={styles.hint}>Deleted {day(n.deletedAt)}</Text>
                      </View>
                      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Restore note" onPress={() => void unbinNote(kv, n.id).then(() => (notesChanged(), refresh()))} style={styles.chip}>
                        <Text style={styles.chipText}>Restore</Text>
                      </Pressable>
                    </View>
                  ))}
                </ScrollView>
                <Pressable android_disableSound accessibilityRole="button" onPress={() => setView({ page: "list" })} style={[styles.btn, { marginTop: 12 }]}>
                  <Text style={styles.btnText}>Back to notes</Text>
                </Pressable>
              </>
            )}
          </>
        )}
      </View>
    </View>
  );
}

/** One note. It saves by itself when you go back, so nothing is lost. */
function Editor({ note, onDone }: { note: NoteItem | null; onDone: () => void }) {
  const [title, setTitle] = useState(note?.title ?? "");
  const [text, setText] = useState(note?.text ?? "");
  const [pinned, setPinned] = useState(Boolean(note?.pinned));
  const savedId = useRef<string | null>(note?.id ?? null);
  const [copied, setCopied] = useState(false);

  const save = async () => {
    const t = title.trim();
    const body = text.trim();
    if (!savedId.current) {
      if (!t && !body) return;
      const n = await addNote(kv, body, t || undefined);
      savedId.current = n.id;
      if (pinned) await updateNote(kv, n.id, { pinned: true });
    } else {
      await updateNote(kv, savedId.current, { title: t, text: body, pinned });
    }
    notesChanged();
  };
  const back = async () => {
    await save();
    onDone();
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.header}>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back to notes" onPress={() => void back()} style={styles.close}>
          <MaterialIcons name="arrow-back" size={22} color="#B3202A" />
        </Pressable>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={pinned ? "Unpin note" : "Pin note"} onPress={() => setPinned(!pinned)} style={styles.close}>
            <MaterialIcons name="push-pin" size={20} color={pinned ? "#B3202A" : "#B9A9AB"} />
          </Pressable>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Copy note" onPress={() => void copyText(`${title.trim() ? `${title.trim()}\n\n` : ""}${text}`).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))} style={styles.close}>
            <MaterialIcons name={copied ? "check" : "content-copy"} size={20} color="#B3202A" />
          </Pressable>
          {savedId.current ? (
            <Pressable
              android_disableSound
              accessibilityRole="button"
              accessibilityLabel="Delete note"
              onPress={() =>
                Alert.alert("Move to the recycle bin?", "You can restore it for 30 days.", [
                  { text: "Keep", style: "cancel" },
                  { text: "Delete", style: "destructive", onPress: () => void binNote(kv, savedId.current!).then(() => (notesChanged(), onDone())) },
                ])
              }
              style={styles.close}
            >
              <MaterialIcons name="delete-outline" size={22} color="#B4233C" />
            </Pressable>
          ) : null}
        </View>
      </View>
      <TextInput value={title} onChangeText={setTitle} placeholder="Title" placeholderTextColor="#9A8A8C" style={styles.titleInput} maxLength={200} />
      <TextInput value={text} onChangeText={setText} placeholder="Write your note…" placeholderTextColor="#9A8A8C" style={styles.bodyInput} multiline textAlignVertical="top" maxLength={20000} />
      <Text style={styles.hint}>Saved automatically when you go back.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 28, borderTopRightRadius: 28, bottom: 0, elevation: 14, left: 0, padding: 20, paddingBottom: 24, position: "absolute", right: 0 },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 10 },
  eyebrow: { color: "#9B1C26", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 26, marginTop: 2 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  syncRow: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8 },
  value: { color: "#2E1A1C", fontSize: 15 },
  hint: { color: "#7A6568", fontSize: 12, lineHeight: 18 },
  chip: { backgroundColor: "#F3E4E4", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { color: "#2E1A1C", fontSize: 13, fontWeight: "600" },
  search: { backgroundColor: "#F9F8F5", borderRadius: 14, color: "#1F1D1B", fontSize: 15, marginBottom: 6, paddingHorizontal: 14, paddingVertical: 10 },
  card: { alignItems: "center", backgroundColor: "#FBF7F7", borderRadius: 16, flexDirection: "row", gap: 10, marginTop: 8, padding: 14 },
  cardTitle: { color: "#2E1A1C", fontSize: 16, fontWeight: "600" },
  cardBody: { color: "#6B5A5C", fontSize: 13, lineHeight: 19, marginTop: 2 },
  btn: { alignItems: "center", backgroundColor: "#F3E4E4", borderRadius: 14, paddingVertical: 14 },
  btnText: { color: "#2E1A1C", fontSize: 15, fontWeight: "600" },
  titleInput: { color: "#1F1D1B", fontFamily: "serif", fontSize: 24, paddingVertical: 6 },
  bodyInput: { color: "#2E1A1C", flex: 1, fontSize: 16, lineHeight: 24, paddingVertical: 8 },
});
