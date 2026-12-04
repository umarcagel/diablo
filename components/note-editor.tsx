import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { Alert, BackHandler, useWindowDimensions, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";

import { NotebookList, SheetFrame, TextEntry } from "@/components/note-sheet";

import { NoteAttachments } from "@/components/note-attachments";
import { NoteBody } from "@/components/note-body";
import { SketchPad } from "@/components/note-sketch";
import { VoiceRecorder } from "@/components/note-voice";
import { attachFile, attachSketch, dropAtt, loadAtts } from "@/lib/note-attachments";
import { attachmentsOf, kindOf, type NoteAtt } from "@/shared/note-attachments";
import { LOOK } from "@/constants/look";
import { copyText } from "@/lib/clipboard";
import { notesChanged } from "@/lib/notes-events";
import { addNote, binNote, kv, updateNote } from "@/lib/storage";
import type { NoteItem } from "@/shared/backup";
import { headings, insertBlock, onTyping, toggleCheck, toggleInline, toggleLine, type LineKind, type Sel } from "@/shared/note-format";
import { TEXT_PX, type NotesPrefs } from "@/shared/notes-prefs";
import { allTags, backlinks, hasShortcut, notebookIdOf, resolveLink, toggleShortcut, withoutTag, withTag, type NbState } from "@/shared/notebooks";
import { noteTitle } from "@/shared/notes";

type Menu = null | "style" | "insert";
type Pick = null | "notebook" | "tag" | "link" | "toc";
type Tool = { icon: React.ComponentProps<typeof MaterialIcons>["name"]; label: string; run: () => void; active?: boolean; off?: boolean };

const when = (iso?: string) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
};

/** One note: read it nicely formatted, tap to edit with the toolbar. Saves by itself. */
export function NoteEditor({ note, prefs, nb, notes, initial, onNb, onOpenNote, onDone }: { note: NoteItem | null; prefs: NotesPrefs; nb: NbState; notes: NoteItem[]; initial?: { notebook?: string; tags?: string[] }; onNb: (s: NbState) => void; onOpenNote: (id: string) => void; onDone: () => void }) {
  const [title, setTitle] = useState(note?.title ?? "");
  const [text, setText] = useState(note?.text ?? "");
  const [pinned, setPinned] = useState(Boolean(note?.pinned));
  const [notebook, setNotebook] = useState<string>(note?.notebook ?? initial?.notebook ?? nb.defaultId);
  const [tags, setTags] = useState<string[]>(note?.tags ?? initial?.tags ?? []);
  const [pick, setPick] = useState<Pick>(null);
  const [atts, setAtts] = useState<NoteAtt[]>([]);
  const [overlay, setOverlay] = useState<null | "voice" | { sketch: string | undefined }>(null);
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;
  const { width: screenW } = useWindowDimensions();
  const [linkQuery, setLinkQuery] = useState("");
  const scroller = useRef<ScrollView>(null);
  const bodyY = useRef(0);
  const headY = useRef<Record<number, number>>({});
  const [editing, setEditing] = useState(!note);
  const [sel, setSel] = useState({ start: 0, end: 0 });
  // Only set while we move the cursor ourselves (after a list item, an undo...); typing leaves the cursor to the phone.
  const [forced, setForced] = useState<{ start: number; end: number } | undefined>(undefined);
  const place = (start: number, end: number) => (setSel({ start, end }), setForced({ start, end }));
  const [menu, setMenu] = useState<Menu>(null);
  const [keys, setKeys] = useState(false);
  const [copied, setCopied] = useState(false);
  const savedId = useRef<string | null>(note?.id ?? null);
  const latest = useRef({ title, text, pinned, notebook, tags });
  latest.current = { title, text, pinned, notebook, tags };
  const dirty = useRef(false);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const hist = useRef<string[]>([note?.text ?? ""]);
  const at = useRef(0);
  const histTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bodyRef = useRef<TextInput>(null);
  const size = TEXT_PX[prefs.textSize];

  useEffect(() => {
    const a = Keyboard.addListener("keyboardDidShow", () => setKeys(true));
    const b = Keyboard.addListener("keyboardDidHide", () => setKeys(false));
    return () => (a.remove(), b.remove());
  }, []);

  const save = useCallback(() => {
    chain.current = chain.current.then(async () => {
      if (!dirty.current) return;
      dirty.current = false;
      const { title: ti, text: te, pinned: pi, notebook: bk, tags: tg } = latest.current;
      const t = ti.trim();
      const body = te.trim();
      if (!savedId.current) {
        if (!t && !body) return;
        const n = await addNote(kv, body, t || undefined, { notebook: bk, tags: tg });
        savedId.current = n.id;
        if (pi) await updateNote(kv, n.id, { pinned: true });
      } else {
        await updateNote(kv, savedId.current, { title: t, text: body, pinned: pi, notebook: bk, tags: tg });
      }
      notesChanged();
    }).catch(() => undefined);
    return chain.current;
  }, []);

  // Save a moment after you stop typing, so closing the app never loses a note.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touch = () => {
    dirty.current = true;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void save(), 900);
  };
  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (histTimer.current) clearTimeout(histTimer.current);
    if (dirty.current) void save();
  }, [save]);

  const pushHistory = (t: string) => {
    if (hist.current[at.current] === t) return;
    hist.current = [...hist.current.slice(0, at.current + 1), t].slice(-80);
    at.current = hist.current.length - 1;
  };
  const apply = (next: Sel) => {
    setText(next.text);
    place(next.start, next.end);
    pushHistory(next.text);
    touch();
  };
  const onChange = (t: string) => {
    const special = onTyping(text, t);
    const final = special?.text ?? t;
    setText(final);
    if (special) place(special.cursor, special.cursor);
    touch();
    if (histTimer.current) clearTimeout(histTimer.current);
    histTimer.current = setTimeout(() => pushHistory(final), 500);
  };
  const undo = (dir: -1 | 1) => {
    pushHistory(text);
    const to = at.current + dir;
    if (to < 0 || to >= hist.current.length) return;
    at.current = to;
    const t = hist.current[to];
    setText(t);
    place(t.length, t.length);
    touch();
  };

  const cur = (): Sel => ({ text, start: Math.min(sel.start, text.length), end: Math.min(sel.end, text.length) });
  const line = (k: LineKind | "plain") => (setMenu(null), apply(toggleLine(cur(), k)));
  const inline = (m: "**" | "*" | "++" | "~~" | "==") => (setMenu(null), apply(toggleInline(cur(), m)));
  const block = (k: "hr" | "code" | "table") => (setMenu(null), apply(insertBlock(cur(), k)));

  const back = async () => {
    await save();
    onDone();
  };
  const backRef = useRef(back);
  backRef.current = back;
  const menuRef = useRef(menu);
  menuRef.current = menu;
  const pickRef = useRef(pick);
  pickRef.current = pick;
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (overlayRef.current) setOverlay(null);
      else if (pickRef.current) setPick(null);
      else if (menuRef.current) setMenu(null);
      else void backRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);
  const startEdit = () => {
    setEditing(true);
    setTimeout(() => bodyRef.current?.focus(), 50);
  };

  const main: Tool[] = [
    { icon: "text-fields", label: "Text style", run: () => setMenu(menu === "style" ? null : "style"), active: menu === "style" },
    { icon: "format-bold", label: "Bold", run: () => inline("**") },
    { icon: "format-italic", label: "Italic", run: () => inline("*") },
    { icon: "format-list-bulleted", label: "Bullet list", run: () => line("bullet") },
    { icon: "check-box", label: "Checklist", run: () => line("check") },
    { icon: "add-circle-outline", label: "Insert", run: () => setMenu(menu === "insert" ? null : "insert"), active: menu === "insert" },
    { icon: "undo", label: "Undo", run: () => undo(-1) },
    { icon: "redo", label: "Redo", run: () => undo(1) },
    { icon: "keyboard-hide", label: "Hide keyboard", run: () => (setMenu(null), Keyboard.dismiss()) },
  ];
  const styleTools: Tool[] = [
    { icon: "looks-one", label: "Header 1", run: () => line("h1") },
    { icon: "looks-two", label: "Header 2", run: () => line("h2") },
    { icon: "looks-3", label: "Header 3", run: () => line("h3") },
    { icon: "notes", label: "Normal text", run: () => line("plain") },
    { icon: "format-underlined", label: "Underline", run: () => inline("++") },
    { icon: "format-strikethrough", label: "Strikethrough", run: () => inline("~~") },
    { icon: "border-color", label: "Highlight", run: () => inline("==") },
    { icon: "format-quote", label: "Quote", run: () => line("quote") },
  ];
  const reloadAtts = async () => {
    if (savedId.current) setAtts(attachmentsOf(await loadAtts(kv), savedId.current));
  };
  useEffect(() => {
    void reloadAtts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** Attachments belong to a saved note, so an empty new note is saved first. */
  const guard = async (fn: (id: string) => Promise<void>) => {
    setMenu(null);
    try {
      if (!savedId.current && !latest.current.title.trim() && !latest.current.text.trim()) {
        setTitle("Untitled");
        latest.current.title = "Untitled";
      }
      dirty.current = true;
      await save();
      if (!savedId.current) return;
      await fn(savedId.current);
      await reloadAtts();
    } catch (e) {
      Alert.alert("Could not attach", e instanceof Error ? e.message : "Please try again.");
    }
  };
  const addPhotos = (camera: boolean, scan: boolean) =>
    guard(async (id) => {
      if (camera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) throw new Error("Camera permission is blocked. Allow it in Android Settings > Apps > Diablo AI > Permissions.");
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.8, allowsEditing: scan };
      const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync({ ...opts, allowsMultipleSelection: true, selectionLimit: 5 });
      if (res.canceled) return;
      for (const a of res.assets) await attachFile(kv, id, { uri: a.uri, name: a.fileName ?? `${scan ? "scan" : "photo"}-${Date.now().toString(36)}.jpg`, mime: a.mimeType ?? "image/jpeg", kind: scan ? "scan" : "image" });
    });
  const addFiles = () =>
    guard(async (id) => {
      const res = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: true });
      if (res.canceled) return;
      for (const a of res.assets) await attachFile(kv, id, { uri: a.uri, name: a.name, mime: a.mimeType ?? "", kind: kindOf(a.mimeType ?? "", a.name) });
    });
  const insertTools: Tool[] = [
    { icon: "photo-library", label: "Photo", run: () => void addPhotos(false, false) },
    { icon: "photo-camera", label: "Camera", run: () => void addPhotos(true, false) },
    { icon: "document-scanner", label: "Scan", run: () => void addPhotos(true, true) },
    { icon: "attach-file", label: "File", run: () => void addFiles() },
    { icon: "mic", label: "Voice note", run: () => (setMenu(null), setOverlay("voice")) },
    { icon: "draw", label: "Sketch", run: () => (setMenu(null), setOverlay({ sketch: undefined })) },
    { icon: "link", label: "Link to note", run: () => (setMenu(null), setLinkQuery(""), setPick("link")) },
    { icon: "format-list-numbered", label: "Numbered list", run: () => line("number") },
    { icon: "horizontal-rule", label: "Divider", run: () => block("hr") },
    { icon: "code", label: "Code block", run: () => block("code") },
    { icon: "table-chart", label: "Table", run: () => block("table") },
  ];

  const setTagList = (next: string[]) => {
    setTags(next);
    latest.current.tags = next;
    touch();
  };
  const setBook = (id: string) => {
    setNotebook(id);
    latest.current.notebook = id;
    touch();
  };
  const bookName = nb.notebooks.find((b) => b.id === notebookIdOf({ notebook }, nb))?.name ?? "";
  const heads = headings(text);
  const here = savedId.current ? notes.find((n) => n.id === savedId.current) ?? null : null;
  const linkedFrom = here ? backlinks(notes, here) : [];
  const starred = savedId.current ? hasShortcut(nb, "note", savedId.current) : false;
  const goNote = async (title: string) => {
    const hit = resolveLink(notes, title);
    if (hit) {
      await save();
      onOpenNote(hit.id);
    } else {
      Alert.alert("No note called that", `Make a new note called “${title}”?`, [
        { text: "Cancel", style: "cancel" },
        { text: "Make it", onPress: () => void addNote(kv, "", title, { notebook }).then((n) => (notesChanged(), save().then(() => onOpenNote(n.id)))) },
      ]);
    }
  };
  const linkChoices = (linkQuery.trim() ? notes.filter((n) => !n.deletedAt && !n.erased && noteTitle(n).toLowerCase().includes(linkQuery.trim().toLowerCase())) : notes.filter((n) => !n.deletedAt && !n.erased)).filter((n) => n.id !== savedId.current).slice(0, 30);
  const fullText = `${title.trim() ? `${title.trim()}\n\n` : ""}${text}`;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={Platform.OS === "android" ? 12 : 0}>
      <View style={styles.header}>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back to notes" onPress={() => void back()} style={styles.iconBtn}>
          <MaterialIcons name="arrow-back" size={26} color={LOOK.accent} />
        </Pressable>
        <View style={{ flexDirection: "row", gap: 4 }}>
          {savedId.current ? (
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={starred ? "Remove from shortcuts" : "Add to shortcuts"} onPress={() => onNb(toggleShortcut(nb, "note", savedId.current!))} style={styles.iconBtn}>
              <MaterialIcons name={starred ? "star" : "star-outline"} size={24} color={starred ? LOOK.accent : LOOK.soft} />
            </Pressable>
          ) : null}
          {!editing && heads.length >= 2 ? (
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Table of contents" onPress={() => setPick("toc")} style={styles.iconBtn}>
              <MaterialIcons name="toc" size={24} color={LOOK.soft} />
            </Pressable>
          ) : null}
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={pinned ? "Unpin note" : "Pin note"} onPress={() => (setPinned(!pinned), (latest.current.pinned = !pinned), touch())} style={styles.iconBtn}>
            <MaterialIcons name="push-pin" size={22} color={pinned ? LOOK.accent : LOOK.faint} />
          </Pressable>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Share note" onPress={() => void Share.share({ message: fullText })} style={styles.iconBtn}>
            <MaterialIcons name="share" size={22} color={LOOK.soft} />
          </Pressable>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Copy note" onPress={() => void copyText(fullText).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))} style={styles.iconBtn}>
            <MaterialIcons name={copied ? "check" : "content-copy"} size={22} color={copied ? LOOK.accent : LOOK.soft} />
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
              style={styles.iconBtn}
            >
              <MaterialIcons name="delete-outline" size={24} color={LOOK.danger} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <ScrollView ref={scroller} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 96 }}>
        {editing ? (
          <TextInput value={title} onChangeText={(v) => (setTitle(v), touch())} placeholder="Title" placeholderTextColor={LOOK.faint} style={[styles.title, { fontSize: Math.round(size * 1.7) }]} multiline maxLength={200} />
        ) : (
          <Pressable accessibilityRole="button" onPress={prefs.editProtect ? undefined : startEdit}>
            <Text style={[styles.title, { fontSize: Math.round(size * 1.7) }]}>{title.trim() || (note ? "Untitled" : "")}</Text>
          </Pressable>
        )}
        {note?.updatedAt || note?.createdAt ? <Text style={styles.when}>{when(note.updatedAt ?? note.createdAt)}</Text> : null}
        <View style={styles.chips}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Change notebook" onPress={() => setPick("notebook")} style={styles.chip}>
            <MaterialIcons name="book" size={16} color={LOOK.soft} />
            <Text style={styles.chipText} numberOfLines={1}>{bookName}</Text>
          </Pressable>
          {tags.map((t) => (
            <Pressable key={t} android_disableSound accessibilityRole="button" accessibilityLabel={`Remove tag ${t}`} onPress={() => setTagList(withoutTag(tags, t))} style={styles.chip}>
              <Text style={styles.chipText}>{t}</Text>
              <MaterialIcons name="close" size={14} color={LOOK.muted} />
            </Pressable>
          ))}
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Add tag" onPress={() => setPick("tag")} style={styles.chip}>
            <MaterialIcons name="add" size={16} color={LOOK.accent} />
            <Text style={[styles.chipText, { color: LOOK.accent }]}>Add tag</Text>
          </Pressable>
        </View>
        {editing ? (
          <TextInput
            ref={bodyRef}
            value={text}
            onChangeText={onChange}
            selection={forced}
            onSelectionChange={(e) => (setSel(e.nativeEvent.selection), setForced(undefined))}
            placeholder="Start writing…"
            placeholderTextColor={LOOK.faint}
            style={[styles.body, { fontSize: size, lineHeight: Math.round(size * 1.5) }]}
            multiline
            scrollEnabled={false}
            textAlignVertical="top"
            maxLength={20000}
            autoFocus={!note}
          />
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel="Edit note" onPress={prefs.editProtect ? undefined : startEdit} onLayout={(e) => (bodyY.current = e.nativeEvent.layout.y)} style={{ minHeight: 200, marginTop: 8 }}>
            {text.trim() ? (
              <NoteBody
                text={text}
                size={size}
                collapsible
                onNote={(t) => void goNote(t)}
                onHeadingY={(ln, y) => (headY.current[ln] = y)}
                onToggleCheck={(ln) => {
                  const next = toggleCheck(text, ln);
                  setText(next);
                  latest.current.text = next;
                  touch();
                }}
              />
            ) : (
              <Text style={{ color: LOOK.faint, fontSize: size }}>This note is empty. Tap to write.</Text>
            )}
          </Pressable>
        )}
        <NoteAttachments items={atts} width={screenW - 40} onRemove={(a) => void dropAtt(kv, savedId.current!, a.id).then(reloadAtts)} onDraw={(a) => setOverlay({ sketch: a.uri })} />
        {!editing && linkedFrom.length ? (
          <View style={{ marginTop: 24 }}>
            <Text style={styles.when}>LINKED FROM</Text>
            {linkedFrom.map((n) => (
              <Pressable key={n.id} android_disableSound accessibilityRole="button" onPress={() => void save().then(() => onOpenNote(n.id))} style={styles.linkRow}>
                <MaterialIcons name="link" size={18} color={LOOK.accent} />
                <Text style={styles.menuText} numberOfLines={1}>{noteTitle(n)}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </ScrollView>

      {overlay === "voice" ? (
        <SheetFrame title="Voice note" onClose={() => setOverlay(null)}>
          <VoiceRecorder
            onCancel={() => setOverlay(null)}
            onDone={(uri, ms) => (setOverlay(null), void guard((id) => attachFile(kv, id, { uri, name: `Voice note ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.m4a`, mime: "audio/mp4", kind: "audio", ms }).then(() => undefined)))}
          />
        </SheetFrame>
      ) : null}
      {overlay && typeof overlay === "object" ? <SketchPad bg={overlay.sketch} onCancel={() => setOverlay(null)} onDone={(sk) => (setOverlay(null), void guard((id) => attachSketch(kv, id, sk)))} /> : null}

      {pick ? (
        <SheetFrame title={pick === "notebook" ? "Move to notebook" : pick === "tag" ? "Add a tag" : pick === "link" ? "Link to a note" : "Contents"} onClose={() => setPick(null)}>
          {pick === "notebook" ? <NotebookList nb={nb} notes={notes} current={notebookIdOf({ notebook }, nb)} onPick={(id) => (setBook(id), setPick(null))} /> : null}
          {pick === "tag" ? (
            <>
              <TextEntry placeholder="Tag name" button="Add" onSubmit={(v) => (setTagList(withTag(tags, v)), setPick(null))} />
              <View style={styles.chips}>
                {allTags(notes).filter((x) => !tags.some((t) => t.toLowerCase() === x.tag.toLowerCase())).slice(0, 12).map((x) => (
                  <Pressable key={x.tag} android_disableSound accessibilityRole="button" onPress={() => (setTagList(withTag(tags, x.tag)), setPick(null))} style={styles.chip}>
                    <Text style={styles.chipText}>{x.tag}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
          {pick === "link" ? (
            <>
              <TextInput autoFocus value={linkQuery} onChangeText={setLinkQuery} placeholder="Search your notes" placeholderTextColor={LOOK.faint} style={styles.pickInput} />
              <ScrollView style={{ maxHeight: 300 }} keyboardShouldPersistTaps="handled">
                {linkChoices.map((n) => (
                  <Pressable key={n.id} android_disableSound accessibilityRole="button" onPress={() => (setPick(null), apply({ ...cur(), text: `${text.slice(0, cur().start)}[[${noteTitle(n)}]]${text.slice(cur().end)}`, start: cur().start + noteTitle(n).length + 4, end: cur().start + noteTitle(n).length + 4 }))} style={styles.linkRow}>
                    <MaterialIcons name="description" size={20} color={LOOK.soft} />
                    <Text style={styles.menuText} numberOfLines={1}>{noteTitle(n)}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </>
          ) : null}
          {pick === "toc" ? (
            <ScrollView style={{ maxHeight: 360 }}>
              {heads.map((h) => (
                <Pressable key={h.line} android_disableSound accessibilityRole="button" onPress={() => (setPick(null), scroller.current?.scrollTo({ y: Math.max(0, bodyY.current + (headY.current[h.line] ?? 0) - 8), animated: true }))} style={[styles.linkRow, { paddingLeft: (h.level - 1) * 16 }]}>
                  <Text style={[styles.menuText, h.level === 1 && { fontWeight: "700" }]} numberOfLines={1}>{h.text}</Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
        </SheetFrame>
      ) : null}

      {!editing && prefs.editProtect ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Edit note" onPress={startEdit} style={styles.fab}>
          <MaterialIcons name="edit" size={26} color="#FFFFFF" />
        </Pressable>
      ) : null}

      {editing ? (
        <View>
          {menu ? (
            <View style={styles.menu}>
              {(menu === "style" ? styleTools : insertTools).map((t) => (
                <Pressable key={t.label} android_disableSound accessibilityRole="button" accessibilityLabel={t.label} onPress={t.run} style={styles.menuItem}>
                  <MaterialIcons name={t.icon} size={22} color={LOOK.accent} />
                  <Text style={styles.menuText}>{t.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <View style={[styles.toolbar, !keys && { marginBottom: 8 }]}>
            {main.filter((t) => keys || t.label !== "Hide keyboard").map((t) => (
              <Pressable key={t.label} android_disableSound accessibilityRole="button" accessibilityLabel={t.label} onPress={t.run} style={[styles.tool, t.active && { backgroundColor: LOOK.chip }]}>
                <MaterialIcons name={t.icon} size={22} color={t.active ? LOOK.accent : LOOK.soft} />
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: 48 },
  iconBtn: { alignItems: "center", height: 44, justifyContent: "center", width: 44 },
  title: { color: LOOK.ink, fontWeight: "700", paddingVertical: 4 },
  when: { color: LOOK.muted, fontSize: 12, marginTop: 2 },
  body: { color: LOOK.ink, marginTop: 8, minHeight: 240, paddingVertical: 4 },
  fab: { alignItems: "center", backgroundColor: LOOK.accent, borderRadius: 999, bottom: 16, elevation: 4, height: 56, justifyContent: "center", position: "absolute", right: 4, width: 56 },
  toolbar: { alignItems: "center", backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 4 },
  tool: { alignItems: "center", borderRadius: 999, flex: 1, height: 44, justifyContent: "center" },
  menu: { backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 16, borderWidth: 1, flexDirection: "row", flexWrap: "wrap", gap: 4, marginBottom: 8, padding: 8 },
  menuItem: { alignItems: "center", flexDirection: "row", gap: 8, minHeight: 44, paddingHorizontal: 12, width: "48%" },
  chips: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  chip: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, flexDirection: "row", gap: 4, maxWidth: 200, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { color: LOOK.ink, fontSize: 13 },
  linkRow: { alignItems: "center", flexDirection: "row", gap: 8, minHeight: 44 },
  pickInput: { backgroundColor: LOOK.chip, borderRadius: 12, color: LOOK.ink, fontSize: 16, marginVertical: 8, minHeight: 48, paddingHorizontal: 12 },
  menuText: { color: LOOK.ink, fontSize: 14 },
});
