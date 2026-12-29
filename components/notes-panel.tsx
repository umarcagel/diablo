import { ScreenFade } from "@/components/screen-fade";
import { appAlert } from "@/lib/app-alert";
import { askUnlock } from "@/lib/app-lock";
import { lockMessage } from "@/shared/app-lock";
import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, FlatList, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { pruneHistory } from "@/lib/note-history";
import { exportNotes, type ExportKind } from "@/lib/notes-export";
import { importNotes } from "@/lib/note-import";
import { useResume } from "@/lib/position";
import { FilesPanel } from "@/components/files-panel";
import { fileUriFor } from "@/lib/files-api";
import { cleanAttachments, loadAtts } from "@/lib/note-attachments";
import { searchAttachments, type AttMap } from "@/shared/note-attachments";
import { NoteEditor } from "@/components/note-editor";
import { NotebooksScreen } from "@/components/notebooks-screen";
import { NotesHome } from "@/components/notes-home";
import { NotebookList, SheetFrame } from "@/components/note-sheet";
import { Sheet } from "@/components/sheet";
import { LIFT_HIGH, LOOK } from "@/constants/look";
import { NAV_PAD } from "@/constants/nav";
import { SCREEN_PANEL } from "@/constants/screen";
import { notesChanged, onNotesChanged } from "@/lib/notes-events";
import { syncNotesNow } from "@/lib/notes-autosync";
import { loadNotesPrefs, saveNotesPrefs } from "@/lib/notes-prefs";
import { lastNotesSync, notesSyncEnabled, setNotesSync, syncStatusLine } from "@/lib/notes-sync";
import { addNote, emptyNoteBin, eraseNote, kv, loadNbState, loadNotes, saveNbState, saveNotes, setNoteState, setNotesPrivate, unbinNote, updateNote } from "@/lib/storage";
import type { NoteItem } from "@/shared/backup";
import { shareNotesFile } from "@/lib/note-share";
import type { SharePart } from "@/shared/note-share";
import { snippetOf } from "@/shared/note-format";
import { archivedNotes, binNotes, noteTitle, searchNotesIn } from "@/shared/notes";
import { emptyState, filterNotes, moveOut, notebookIdOf, type NbState, type NoteFilter } from "@/shared/notebooks";
import { DEFAULT_PREFS, SIZES, SORTS, sortedNotes, type NotesPrefs } from "@/shared/notes-prefs";
import { RefreshButton } from "@/components/refresh-button";

type Page = { page: "list" } | { page: "bin" } | { page: "archive" } | { page: "edit"; id: string | null };
type Tab = "home" | "notes" | "books";
type Sheet = null | "sort" | "more" | { move: string } | { moveMany: string[] };

const day = (iso?: string) => {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  const now = new Date();
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
};

export function NotesPanel({ onClose, onOpenPhoneNotes, onOpenInbox }: { onClose: () => void; onOpenPhoneNotes?: () => void; onOpenInbox?: () => void }) {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [page, setPage] = useState<Page>({ page: "list" });
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  /** Notes ticked in the list (long-press one to start). */
  const [chosen, setChosen] = useState<string[]>([]);
  const tick = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const markPrivate = async (on: boolean) => {
    const n = await setNotesPrivate(kv, chosen, on);
    setChosen([]);
    notesChanged();
    void refresh();
    appAlert(on ? "Private" : "Not private", n ? `${n} note${n === 1 ? " is" : "s are"} now ${on ? "private. They stay on this phone and are never sent to any AI, shared or synced." : "no longer private."}` : "Nothing changed.");
  };
  const shareChosen = () => {
    const parts: SharePart[] = notes.filter((n) => chosen.includes(n.id) && !n.private && !n.locked && !n.deletedAt && !n.erased).map((n) => ({ title: noteTitle(n), text: n.text, tags: n.tags }));
    const left = chosen.length - parts.length;
    if (!parts.length) return appAlert("Nothing to share", "Private and locked notes are never shared.");
    const go = (fmt: "txt" | "md") => void shareNotesFile(parts, fmt).then((r) => { if (r.ok) setChosen([]); else if (r.reason) appAlert("Not shared", r.reason); });
    appAlert("Share as one file", `${parts.length} note${parts.length === 1 ? "" : "s"}${left ? ` (${left} private or locked left out)` : ""}. Pick the file type.`, [
      { text: "Text (.txt)", onPress: () => go("txt") },
      { text: "Markdown (.md)", onPress: () => go("md") },
      { text: "Cancel", style: "cancel" },
    ]);
  };
  const [importing, setImporting] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const runImport = (chosen?: { uri: string; name: string; size?: number }[]) => {
    void importNotes(setImporting, chosen)
      .then((r) => {
        setImporting(null);
        if (!r) return;
        void refresh();
        const extra = `${r.attachments ? ` ${r.attachments} attachment${r.attachments === 1 ? "" : "s"} saved; the words inside pictures are being read in the background.` : ""}${r.duplicates ? ` ${r.duplicates} already in your notes were skipped.` : ""}`;
        appAlert(r.notes ? `Imported ${r.notes} note${r.notes === 1 ? "" : "s"}` : "Nothing imported", r.skipped.length ? `Could not use: ${r.skipped.slice(0, 5).join(", ")}. Diablo can import Evernote (.enex), Markdown, HTML and text files.${extra}` : `They are in your notes now.${extra}`);
      })
      .catch(() => (setImporting(null), appAlert("Import failed", "That file could not be read.")));
  };
  const listRef = useRef<FlatList<NoteItem>>(null);
  const listResume = useResume("list:notes", (y) => listRef.current?.scrollToOffset({ offset: y, animated: false }));
  const again = listResume.again;
  const setListRef = useCallback(
    (r: FlatList<NoteItem> | null) => {
      listRef.current = r;
      if (r) again();
    },
    [again],
  );
  const [prefs, setPrefs] = useState<NotesPrefs>(DEFAULT_PREFS);
  const [status, setStatus] = useState("");
  const [syncOn, setSyncOn] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [atts, setAtts] = useState<AttMap>({});
  const [tab, setTab] = useState<Tab>("home");
  const [nb, setNbState] = useState<NbState>(emptyState());
  const [filter, setFilter] = useState<NoteFilter>({});
  const [loadFailed, setLoadFailed] = useState(false);

  const refresh = useCallback(async () => {
    let list: NoteItem[];
    try {
      list = await loadNotes(kv);
      setLoadFailed(false);
    } catch {
      // Unreadable is not the same as empty: say so, change nothing, and clean nothing up.
      setLoadFailed(true);
      return;
    }
    setNotes(list);
    setNbState(await loadNbState(kv));
    setAtts(await loadAtts(kv));
    // History and attachments are only tidied when the list really has notes in it.
    const live = new Set(list.filter((n) => !n.erased).map((n) => n.id));
    if (live.size) {
      void pruneHistory(kv, live);
      void cleanAttachments(kv, live);
    }
    setSyncOn(await notesSyncEnabled(kv));
    setStatus(syncStatusLine(await lastNotesSync(kv)));
  }, []);
  useEffect(() => {
    void refresh();
    void loadNotesPrefs().then(setPrefs);
    return onNotesChanged(() => void refresh());
  }, [refresh]);

  const setNb = (next: NbState) => {
    setNbState(next);
    void saveNbState(kv, next).then(() => notesChanged());
  };
  const setPref = (next: NotesPrefs) => {
    setPrefs(next);
    void saveNotesPrefs(next);
  };

  // The phone's back button goes up one level instead of leaving Notes altogether.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (sheet) setSheet(null);
      else if (chosen.length) setChosen([]);
      else if (page.page === "bin" || page.page === "archive") setPage({ page: "list" });
      else if (page.page === "list" && searching) (setSearching(false), setQuery(""));
      else if (page.page === "list" && (filter.notebook || filter.tag)) setFilter({});
      else if (page.page === "list" && tab !== "home") setTab("home");
      else if (page.page === "list") onClose();
      else return false; // the editor handles its own back button
      return true;
    });
    return () => sub.remove();
  }, [sheet, chosen.length, page.page, searching, filter, tab, onClose]);

  const syncNow = async () => {
    setSyncing(true);
    await syncNotesNow().catch(() => null);
    setSyncing(false);
    await refresh();
  };

  const all = sortedNotes(filterNotes(notes, filter, nb), prefs.sort);
  const attHits = query.trim() ? searchAttachments(atts, query) : [];
  const shown = query.trim() ? [...searchNotesIn(notes, query, 100), ...notes.filter((n) => attHits.includes(n.id) && !n.deletedAt && !n.archivedAt && !n.erased && !searchNotesIn(notes, query, 100).some((x) => x.id === n.id))] : all;
  const open = (id: string) => {
    if (!notes.find((n) => n.id === id)?.locked) return setPage({ page: "edit", id });
    void askUnlock("Open this note").then((r) => {
      if (r === "ok") setPage({ page: "edit", id });
      else if (lockMessage(r)) appAlert("Lock", lockMessage(r));
    });
  };
  const showFilter = (f: NoteFilter) => (setFilter(f), setQuery(""), setSearching(false), setTab("notes"));
  const filterName = filter.notebook ? nb.notebooks.find((b) => b.id === filter.notebook)?.name : filter.tag;
  const tabTo = (t: Tab) => (setFilter({}), setQuery(""), setSearching(false), setTab(t));
  const newNote = () => setPage({ page: "edit", id: null });
  const bin = binNotes(notes);
  const archived = archivedNotes(notes);

  const eraseOne = (n: NoteItem) =>
    appAlert("Delete for good?", `“${noteTitle(n)}” will be gone and cannot be restored.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void eraseNote(kv, n.id, syncOn).then(() => (notesChanged(), syncOn ? syncNow() : refresh())) },
    ]);
  const emptyBin = () =>
    appAlert("Empty the bin?", `${bin.length} note${bin.length === 1 ? "" : "s"} will be deleted for good. This cannot be undone.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Empty", style: "destructive", onPress: () => void emptyNoteBin(kv, syncOn).then(() => (notesChanged(), syncOn ? syncNow() : refresh())) },
    ]);

  if (page.page === "edit") {
    return (
      <View style={styles.panel}>
      <ScreenFade />
      {loadFailed ? (
        <View style={{ backgroundColor: LOOK.chip, borderRadius: 12, margin: 16, padding: 16 }}>
          <Text style={{ color: LOOK.ink, fontSize: 15 }}>Your notes could not be read just now. Nothing was changed or deleted, and new notes are not saved until they can be read, so nothing gets overwritten.</Text>
          <Pressable android_disableSound accessibilityRole="button" onPress={() => void refresh()} style={{ alignSelf: "flex-start", paddingVertical: 12 }}>
            <Text style={{ color: LOOK.accent, fontSize: 15 }}>Try again</Text>
          </Pressable>
        </View>
      ) : null}
        <NoteEditor
          key={page.id ?? "new"}
          note={notes.find((n) => n.id === page.id) ?? null}
          prefs={prefs}
          nb={nb}
          notes={notes}
          initial={{ ...(filter.notebook ? { notebook: filter.notebook } : {}), ...(filter.tag ? { tags: [filter.tag] } : {}) }}
          onNb={setNb}
          onOpenNote={open}
          onDone={() => {
            setPage({ page: "list" });
            void refresh();
          }}
        />
      </View>
    );
  }

  if (page.page === "archive") {
    return (
      <View style={styles.panel}>
        <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back to notes" onPress={() => setPage({ page: "list" })} style={styles.iconBtn}>
            <MaterialIcons name="arrow-back" size={26} color={LOOK.accent} />
          </Pressable>
          <Text style={styles.screenTitle}>Archived notes</Text>
        </View>
        <Text style={styles.hint}>Archived notes are out of the way but not deleted.</Text>
        <FlatList
          data={archived}
          keyExtractor={(n) => n.id}
          contentContainerStyle={{ paddingBottom: NAV_PAD + 16 }}
          ListEmptyComponent={<Text style={[styles.hint, { marginTop: 16 }]}>Nothing archived.</Text>}
          renderItem={({ item: n }) => (
            <View style={styles.binRow}>
              <Pressable android_disableSound accessibilityRole="button" onPress={() => open(n.id)} style={{ flex: 1 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>{noteTitle(n)}</Text>
                <Text style={styles.hint}>{n.locked ? "Locked" : `Archived ${day(n.archivedAt)}`}</Text>
              </Pressable>
              <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Move back to notes" onPress={() => void setNoteState(kv, n.id, "unarchive").then(() => (notesChanged(), refresh()))} style={styles.chip}>
                <Text style={styles.chipText}>Unarchive</Text>
              </Pressable>
            </View>
          )}
        />
      </View>
    );
  }

  if (page.page === "bin") {
    return (
      <View style={styles.panel}>
      <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back to notes" onPress={() => setPage({ page: "list" })} style={styles.iconBtn}>
            <MaterialIcons name="arrow-back" size={26} color={LOOK.accent} />
          </Pressable>
          <Text style={styles.screenTitle}>Deleted notes</Text>
          <View style={{ flex: 1 }} />
          {bin.length ? (
            <Pressable android_disableSound accessibilityRole="button" onPress={emptyBin} style={styles.chip}>
              <Text style={[styles.chipText, { color: LOOK.danger }]}>Empty bin</Text>
            </Pressable>
          ) : null}
        </View>
        <Text style={styles.hint}>Deleted notes stay here for 30 days, then they are erased for good.</Text>
        <FlatList
          data={bin}
          keyExtractor={(n) => n.id}
          contentContainerStyle={{ paddingBottom: NAV_PAD + 16 }}
          ListEmptyComponent={<Text style={[styles.hint, { marginTop: 16 }]}>The bin is empty.</Text>}
          renderItem={({ item: n }) => (
            <View style={styles.binRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>{noteTitle(n)}</Text>
                <Text style={styles.hint}>Deleted {day(n.deletedAt)}</Text>
              </View>
              <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Restore note" onPress={() => void unbinNote(kv, n.id).then(() => (notesChanged(), refresh()))} style={styles.chip}>
                <Text style={styles.chipText}>Restore</Text>
              </Pressable>
              <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Delete for good" hitSlop={8} onPress={() => eraseOne(n)} style={styles.iconBtn}>
                <MaterialIcons name="delete-forever" size={24} color={LOOK.danger} />
              </Pressable>
            </View>
          )}
        />
      </View>
    );
  }

  return (
    <View style={styles.panel}>
      <ScreenFade />
      {chosen.length ? (
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Clear selection" onPress={() => setChosen([])} style={styles.iconBtn}>
            <MaterialIcons name="close" size={26} color={LOOK.accent} />
          </Pressable>
          <Text style={[styles.rowTitle, { flex: 1 }]}>{chosen.length} selected</Text>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Select all notes shown" onPress={() => setChosen(shown.map((x) => x.id))} style={styles.iconBtn}>
            <MaterialIcons name="select-all" size={24} color={LOOK.ink} />
          </Pressable>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Make private" onPress={() => void markPrivate(true)} style={styles.iconBtn}>
            <MaterialIcons name="shield" size={24} color={LOOK.ink} />
          </Pressable>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Make not private" onPress={() => void markPrivate(false)} style={styles.iconBtn}>
            <MaterialIcons name="remove-moderator" size={24} color={LOOK.ink} />
          </Pressable>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Share as a text file" onPress={shareChosen} style={styles.iconBtn}>
            <MaterialIcons name="description" size={24} color={LOOK.ink} />
          </Pressable>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Move to notebook" onPress={() => setSheet({ moveMany: chosen })} style={styles.iconBtn}>
            <MaterialIcons name="drive-file-move-outline" size={24} color={LOOK.ink} />
          </Pressable>
        </View>
      ) : null}
      <View style={[styles.header, chosen.length ? { display: "none" } : null]}>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close notes" onPress={onClose} style={styles.iconBtn}>
          <MaterialIcons name="arrow-back" size={26} color={LOOK.accent} />
        </Pressable>
        {searching ? (
          <TextInput autoFocus value={query} onChangeText={setQuery} placeholder="Search notes" placeholderTextColor={LOOK.faint} style={styles.searchInput} />
        ) : (
          <View style={{ flex: 1 }} />
        )}
        {searching ? null : <RefreshButton onPress={refresh} />}
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={searching ? "Close search" : "Search notes"} onPress={() => (searching ? (setSearching(false), setQuery("")) : setSearching(true))} style={styles.iconBtn}>
          <MaterialIcons name={searching ? "close" : "search"} size={24} color={LOOK.ink} />
        </Pressable>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Sort and view" onPress={() => setSheet("sort")} style={styles.iconBtn}>
          <MaterialIcons name="sort" size={24} color={LOOK.ink} />
        </Pressable>
      </View>

      {tab === "home" && !searching ? (
        <NotesHome
          notes={notes}
          nb={nb}
          onScratch={(t) => setNb({ ...nb, scratch: t })}
          onSaveScratch={(t) => void addNote(kv, t.trim(), undefined, { notebook: nb.defaultId }).then(() => (setNb({ ...nb, scratch: "" }), refresh()))}
          onOpen={open}
          onOpenNotebook={(id) => showFilter({ notebook: id })}
          onOpenTag={(tag) => showFilter({ tag })}
        />
      ) : tab === "books" && !searching ? (
        <NotebooksScreen
          notes={notes}
          nb={nb}
          onNb={setNb}
          onDeleteNotebook={(id) => void loadNotes(kv).then((ns) => saveNotes(kv, moveOut(ns, id))).then(() => (notesChanged(), refresh()))}
          onOpenNotebook={(id) => showFilter({ notebook: id })}
          onOpenTag={(tag) => showFilter({ tag })}
        />
      ) : (
      <FlatList
        ref={setListRef}
        onScroll={listResume.onScroll}
        scrollEventThrottle={listResume.scrollEventThrottle}
        onContentSizeChange={listResume.onContentSizeChange}
        data={shown}
        keyExtractor={(n) => n.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: NAV_PAD + 120 }}
        ListHeaderComponent={<Text style={styles.count}>{filterName && !query.trim() ? `${filterName.toUpperCase()} · ${all.length}` : query.trim() ? `${shown.length} RESULT${shown.length === 1 ? "" : "S"}` : `${all.length} NOTE${all.length === 1 ? "" : "S"}`}</Text>}
        ListEmptyComponent={<Text style={[styles.hint, { marginTop: 24, textAlign: "center" }]}>{query.trim() ? "No notes match." : "No notes yet. Tap the + button, or tell Diablo: “note down …”."}</Text>}
        renderItem={({ item: n }) => {
          const snip = n.locked ? "Locked" : prefs.snippets ? snippetOf(n) : "";
          return (
            <Pressable android_disableSound accessibilityRole="button" onPress={() => (chosen.length ? tick(n.id) : open(n.id))} onLongPress={() => tick(n.id)} style={[styles.row, chosen.includes(n.id) && { backgroundColor: LOOK.line }]}>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Text style={[styles.rowTitle, { flex: 1 }]} numberOfLines={1}>{noteTitle(n)}</Text>
                {chosen.includes(n.id) ? <MaterialIcons name="check-circle" size={18} color={LOOK.accent} /> : null}
                {n.private ? <MaterialIcons name="shield" size={16} color={LOOK.muted} /> : null}
                {n.locked ? <MaterialIcons name="lock-outline" size={16} color={LOOK.muted} /> : null}
                {n.pinned ? <MaterialIcons name="push-pin" size={16} color={LOOK.accent} /> : null}
              </View>
              {snip ? <Text style={styles.rowBody} numberOfLines={3}>{snip}</Text> : null}
              <Text style={styles.rowDate}>{day(n.updatedAt ?? n.createdAt)}</Text>
            </Pressable>
          );
        }}
      />

      )}

      <View pointerEvents="box-none" style={[styles.floating, { bottom: NAV_PAD - 20 }]}>
        <View style={styles.bar}>
          {([["home", "home", "Home"], ["notes", "description", "Notes"], ["books", "book", "Notebooks"]] as const).map(([t, icon, label]) => (
            <Pressable key={t} android_disableSound accessibilityRole="tab" accessibilityState={{ selected: tab === t }} onPress={() => tabTo(t)} style={[styles.barItem, tab === t && styles.barOn]}>
              <MaterialIcons name={icon} size={24} color={tab === t ? LOOK.accent : LOOK.ink} />
              <Text style={[styles.barText, tab === t && { color: LOOK.accent }]}>{label}</Text>
            </Pressable>
          ))}
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="More" onPress={() => setSheet("more")} style={styles.barItem}>
            <MaterialIcons name="more-horiz" size={24} color={LOOK.ink} />
            <Text style={styles.barText}>More</Text>
          </Pressable>
        </View>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Ask Diablo" onPress={onClose} style={[styles.fab, { backgroundColor: LOOK.ink }]}>
          <MaterialIcons name="auto-awesome" size={26} color="#FFFFFF" />
        </Pressable>
      </View>
      <Pressable android_disableSound accessibilityRole="button" tick accessibilityLabel="New note" onPress={newNote} style={[styles.fab, styles.fabNew, { bottom: NAV_PAD + 56 }]}>
        <MaterialIcons name="note-add" size={26} color="#FFFFFF" />
      </Pressable>

      {picking ? (
        <View style={StyleSheet.absoluteFill}>
          <FilesPanel
            onClose={() => setPicking(false)}
            pick={(i) => {
              setPicking(false);
              runImport([{ uri: fileUriFor(i.path), name: i.name, size: i.size }]);
            }}
          />
        </View>
      ) : null}
      {importing ? (
        <View pointerEvents="none" style={styles.importPill}>
          <Text style={styles.importText}>{importing}</Text>
        </View>
      ) : null}
      {sheet && typeof sheet === "object" ? (
        <SheetFrame title="Move to notebook" onClose={() => setSheet(null)}>
          <NotebookList nb={nb} notes={notes} current={"move" in sheet ? notebookIdOf(notes.find((n) => n.id === sheet.move) ?? {}, nb) : ""} onPick={(id) => void Promise.all(("move" in sheet ? [sheet.move] : sheet.moveMany).map((nid) => updateNote(kv, nid, { notebook: id }))).then(() => (setSheet(null), setChosen([]), notesChanged(), refresh()))} />
        </SheetFrame>
      ) : null}

      {sheet === "sort" || sheet === "more" ? (
        <Sheet visible title={sheet === "sort" ? "Sort notes" : "More"} onClose={() => setSheet(null)}>
          <View style={styles.sheetBody}>
            {sheet === "sort" ? (
              <>
                                {SORTS.map((s) => (
                  <Pressable key={s.id} android_disableSound accessibilityRole="radio" accessibilityState={{ selected: prefs.sort === s.id }} onPress={() => setPref({ ...prefs, sort: s.id })} style={styles.sheetRow}>
                    <MaterialIcons name={prefs.sort === s.id ? "radio-button-checked" : "radio-button-unchecked"} size={22} color={prefs.sort === s.id ? LOOK.accent : LOOK.muted} />
                    <Text style={styles.sheetText}>{s.label}</Text>
                  </Pressable>
                ))}
                <View style={styles.sheetRow}>
                  <Text style={[styles.sheetText, { flex: 1 }]}>Show note previews</Text>
                  <Switch value={prefs.snippets} onValueChange={(v) => setPref({ ...prefs, snippets: v })} trackColor={{ true: LOOK.accent, false: LOOK.line }} />
                </View>
              </>
            ) : (
              <>
                <View style={styles.sheetRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sheetText}>Keep in Google Drive</Text>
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
                    trackColor={{ true: LOOK.accent, false: LOOK.line }}
                  />
                </View>
                <Pressable
                  android_disableSound
                  accessibilityRole="button"
                  onPress={() => {
                    setSheet(null);
                    const run = (kind: ExportKind) =>
                      void exportNotes(kind)
                        .then((r) => {
                          if (!r.ok) return r.reason ? appAlert("Not exported", r.reason) : undefined;
                          appAlert("Notes exported", `${r.count} note${r.count === 1 ? "" : "s"} saved as “${r.name}” in the folder you chose.${r.skipped ? ` ${r.skipped} attachment${r.skipped === 1 ? " was" : "s were"} too big or unreadable and left out.` : ""}`);
                        })
                        .catch(() => appAlert("Export failed", "The notes could not be saved there. Try another folder."));
                    appAlert("Export all notes", "Which format?", [
                      { text: "Markdown files (.zip)", onPress: () => run("markdown") },
                      { text: "Evernote (.enex)", onPress: () => run("enex") },
                      { text: "One text file", onPress: () => run("text") },
                      { text: "Cancel", style: "cancel" },
                    ]);
                  }}
                  style={styles.sheetRow}
                >
                  <MaterialIcons name="file-download" size={22} color={LOOK.soft} />
                  <Text style={styles.sheetText}>Export all notes</Text>
                </Pressable>
                <Pressable
                  android_disableSound
                  accessibilityRole="button"
                  onPress={() => {
                    setSheet(null);
                    appAlert("Import notes", "Diablo's own file browser shows every file, whatever its type. The phone's chooser can hide types it does not know, like Evernote .enex.", [
                      { text: "Diablo Files (all types)", onPress: () => setPicking(true) },
                      { text: "Phone's chooser", onPress: () => runImport() },
                      { text: "Cancel", style: "cancel" },
                    ]);
                  }}
                  style={styles.sheetRow}
                >
                  <MaterialIcons name="file-upload" size={22} color={LOOK.soft} />
                  <Text style={styles.sheetText}>Import notes (Evernote, Markdown, HTML, text)</Text>
                </Pressable>
                <Pressable android_disableSound accessibilityRole="button" onPress={() => (setSheet(null), setPage({ page: "archive" }))} style={styles.sheetRow}>
                  <MaterialIcons name="archive" size={22} color={LOOK.soft} />
                  <Text style={styles.sheetText}>{archived.length ? `Archived notes (${archived.length})` : "Archived notes"}</Text>
                </Pressable>
                <Pressable android_disableSound accessibilityRole="button" onPress={() => (setSheet(null), setPage({ page: "bin" }))} style={styles.sheetRow}>
                  <MaterialIcons name="delete-outline" size={22} color={LOOK.soft} />
                  <Text style={styles.sheetText}>{bin.length ? `Deleted notes (${bin.length})` : "Deleted notes"}</Text>
                </Pressable>
                {onOpenInbox ? (
                  <Pressable android_disableSound accessibilityRole="button" onPress={onOpenInbox} style={styles.sheetRow}>
                    <MaterialIcons name="checklist" size={22} color={LOOK.soft} />
                    <Text style={styles.sheetText}>Tasks & inbox</Text>
                  </Pressable>
                ) : null}
                {onOpenPhoneNotes ? (
                  <Pressable android_disableSound accessibilityRole="button" onPress={onOpenPhoneNotes} style={styles.sheetRow}>
                    <MaterialIcons name="description" size={22} color={LOOK.soft} />
                    <Text style={styles.sheetText}>Phone notes</Text>
                  </Pressable>
                ) : null}
                <Text style={styles.sheetTitle}>Note text size</Text>
                <View style={styles.sizes}>
                  {SIZES.map((s) => (
                    <Pressable key={s.id} android_disableSound accessibilityRole="radio" accessibilityState={{ selected: prefs.textSize === s.id }} onPress={() => setPref({ ...prefs, textSize: s.id })} style={[styles.size, prefs.textSize === s.id && { backgroundColor: LOOK.accent }]}>
                      <Text style={[styles.chipText, prefs.textSize === s.id && { color: "#FFFFFF" }]}>{s.label}</Text>
                    </Pressable>
                  ))}
                </View>
                <View style={styles.sheetRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sheetText}>Edit protection</Text>
                    <Text style={styles.hint}>Notes open read-only. Tap the pencil to edit.</Text>
                  </View>
                  <Switch value={prefs.editProtect} onValueChange={(v) => setPref({ ...prefs, editProtect: v })} trackColor={{ true: LOOK.accent, false: LOOK.line }} />
                </View>
              </>
            )}
          </View>
        </Sheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  importPill: { alignSelf: "center", backgroundColor: LOOK.ink, borderRadius: 999, bottom: 96, paddingHorizontal: 16, paddingVertical: 8, position: "absolute" },
  importText: { color: LOOK.card, fontSize: 14 },
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 4, minHeight: 48 },
  iconBtn: { alignItems: "center", height: 44, justifyContent: "center", width: 44 },
  screenTitle: { color: LOOK.ink, fontFamily: LOOK.serif, fontSize: 22 },
  searchInput: { color: LOOK.ink, flex: 1, fontSize: 17, minHeight: 44 },
  count: { color: LOOK.muted, fontSize: 13, fontWeight: "600", letterSpacing: 1, paddingBottom: 8, paddingTop: 12 },
  hint: { color: LOOK.muted, fontSize: 12, lineHeight: 18 },
  chip: { backgroundColor: LOOK.chip, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { color: LOOK.ink, fontSize: 13, fontWeight: "600" },
  row: { borderTopColor: LOOK.line, borderTopWidth: 1, gap: 4, paddingVertical: 16 },
  rowTitle: { color: LOOK.ink, fontSize: 18, fontWeight: "700" },
  rowBody: { color: LOOK.muted, fontSize: 16, lineHeight: 23 },
  rowDate: { color: LOOK.quiet, fontSize: 13, marginTop: 4 },
  binRow: { alignItems: "center", borderTopColor: LOOK.line, borderTopWidth: 1, flexDirection: "row", gap: 8, paddingVertical: 12 },
  floating: { alignItems: "center", flexDirection: "row", gap: 8, justifyContent: "space-between", left: 16, position: "absolute", right: 16 },
  bar: { ...LIFT_HIGH, alignItems: "center", backgroundColor: LOOK.card, borderRadius: 999, flexDirection: "row", paddingHorizontal: 4, paddingVertical: 4 },
  barItem: { alignItems: "center", borderRadius: 999, minWidth: 64, paddingHorizontal: 4, paddingVertical: 4 },
  barOn: { backgroundColor: LOOK.chip },
  barText: { color: LOOK.ink, fontSize: 12 },
  fab: { ...LIFT_HIGH, alignItems: "center", borderRadius: 999, height: 56, justifyContent: "center", width: 56 },
  fabNew: { backgroundColor: LOOK.accent, position: "absolute", right: 16 },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.28)" },
  sheetBody: { backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 4 },
  sheetTitle: { color: LOOK.muted, fontSize: 13, letterSpacing: 1, marginBottom: 4, marginTop: 8, textTransform: "uppercase" },
  sheetRow: { alignItems: "center", flexDirection: "row", gap: 12, minHeight: 52 },
  sheetText: { color: LOOK.ink, fontSize: 16 },
  sizes: { flexDirection: "row", gap: 8, marginBottom: 8, marginTop: 4 },
  size: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, flex: 1, justifyContent: "center", minHeight: 40 },
});
