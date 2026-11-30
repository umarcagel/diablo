import { MaterialIcons } from "@expo/vector-icons";
import { SCREEN_PANEL } from "@/constants/screen";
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

export function NotesPanel({ onClose, onOpenPhoneNotes, onOpenInbox }: { onClose: () => void; onOpenPhoneNotes?: () => void; onOpenInbox?: () => void }) {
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
              <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close notes" onPress={onClose} style={styles.backBtn}>
                <MaterialIcons name="arrow-back" size={26} color="#A31621" />
              </Pressable>
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={styles.title}>{view.page === "bin" ? "Deleted notes" : "Notes"}</Text>
              </View>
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
                    trackColor={{ true: "#A31621", false: "#E7E4DE" }}
                  />
                </View>
                {onOpenPhoneNotes || onOpenInbox ? (
                  <View style={styles.links}>
                    {onOpenPhoneNotes ? (
                      <Pressable android_disableSound accessibilityRole="button" onPress={onOpenPhoneNotes} style={styles.linkChip}>
                        <MaterialIcons name="description" size={18} color="#44546F" />
                        <Text style={styles.chipText}>Notes on this phone</Text>
                      </Pressable>
                    ) : null}
                    {onOpenInbox ? (
                      <Pressable android_disableSound accessibilityRole="button" onPress={onOpenInbox} style={styles.linkChip}>
                        <MaterialIcons name="inbox" size={18} color="#44546F" />
                        <Text style={styles.chipText}>Tasks & inbox</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
                <TextInput value={query} onChangeText={setQuery} placeholder="Search notes" placeholderTextColor="#77736D" style={styles.search} />
                <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
                  {shown.length === 0 ? <Text style={[styles.hint, { marginTop: 14 }]}>{query.trim() ? "No notes match." : "No notes yet. Tap New note, or tell Diablo: “note down …”."}</Text> : null}
                  {shown.map((n) => (
                    <Pressable key={n.id} android_disableSound accessibilityRole="button" onPress={() => setView({ page: "edit", id: n.id })} style={styles.card}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cardTitle} numberOfLines={1}>{noteTitle(n)}</Text>
                        {n.text.trim() ? <Text style={styles.cardBody} numberOfLines={2}>{n.text}</Text> : null}
                      </View>
                      <View style={{ alignItems: "flex-end", gap: 4 }}>
                        {n.pinned ? <MaterialIcons name="push-pin" size={16} color="#A31621" /> : null}
                        <Text style={styles.hint}>{day(n.updatedAt ?? n.createdAt)}</Text>
                      </View>
                    </Pressable>
                  ))}
                </ScrollView>
                <View style={{ flexDirection: "row", gap: 12, marginTop: 12 }}>
                  <Pressable android_disableSound accessibilityRole="button" onPress={() => setView({ page: "edit", id: null })} style={[styles.btn, { flex: 2, backgroundColor: "#A31621" }]}>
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
          <MaterialIcons name="arrow-back" size={22} color="#A31621" />
        </Pressable>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={pinned ? "Unpin note" : "Pin note"} onPress={() => setPinned(!pinned)} style={styles.close}>
            <MaterialIcons name="push-pin" size={20} color={pinned ? "#A31621" : "#A19D96"} />
          </Pressable>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Copy note" onPress={() => void copyText(`${title.trim() ? `${title.trim()}\n\n` : ""}${text}`).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))} style={styles.close}>
            <MaterialIcons name={copied ? "check" : "content-copy"} size={20} color="#A31621" />
          </Pressable>
          {savedId.current ? (
            <Pressable
              android_disableSound
              accessibilityRole="button"
              accessibilityLabel="Delete note"
              onPress={() =>
                Alert.alert("Delete?", "This note will go to the recycle bin, where it stays for 30 days.", [
                  { text: "Cancel", style: "cancel" },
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
      <TextInput value={title} onChangeText={setTitle} placeholder="Title" placeholderTextColor="#77736D" style={styles.titleInput} maxLength={200} />
      <TextInput value={text} onChangeText={setText} placeholder="Write your note…" placeholderTextColor="#77736D" style={styles.bodyInput} multiline textAlignVertical="top" maxLength={20000} />
      <Text style={styles.hint}>Saved automatically when you go back.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  links: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 },
  linkChip: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 999, flexDirection: "row", gap: 8, minHeight: 40, paddingHorizontal: 12 },
  eyebrow: { color: "#A31621", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 22 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  syncRow: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8 },
  value: { color: "#1F1D1B", fontSize: 15 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18 },
  chip: { backgroundColor: "#F0EEE9", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { color: "#1F1D1B", fontSize: 13, fontWeight: "600" },
  search: { backgroundColor: "#F9F8F5", borderRadius: 16, color: "#1F1D1B", fontSize: 15, marginBottom: 6, paddingHorizontal: 14, paddingVertical: 10 },
  card: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 16, flexDirection: "row", gap: 12, marginTop: 8, padding: 14 },
  cardTitle: { color: "#1F1D1B", fontSize: 16, fontWeight: "600" },
  cardBody: { color: "#4A4743", fontSize: 13, lineHeight: 19, marginTop: 2 },
  btn: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 16, paddingVertical: 14 },
  btnText: { color: "#1F1D1B", fontSize: 15, fontWeight: "600" },
  titleInput: { color: "#1F1D1B", fontFamily: "serif", fontSize: 24, paddingVertical: 6 },
  bodyInput: { color: "#1F1D1B", flex: 1, fontSize: 16, lineHeight: 24, paddingVertical: 8 },
});
