import { MaterialIcons } from "@expo/vector-icons";
import { appAlert } from "@/lib/app-alert";
import { askUnlock } from "@/lib/app-lock";
import { lockMessage } from "@/shared/app-lock";
import { useCallback, useEffect, useRef, useState } from "react";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { BackHandler, useWindowDimensions, Keyboard, KeyboardAvoidingView, Platform, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { NotebookList, SheetFrame, TextEntry } from "@/components/note-sheet";

import { NoteAttachments } from "@/components/note-attachments";
import { NoteBody } from "@/components/note-body";
import { SketchPad } from "@/components/note-sketch";
import { VoiceRecorder } from "@/components/note-voice";
import { actionLines, AI_LABELS, DUE_LABELS, dueDateFor, LANGS, openChecks, type DueChoice, type NoteAiAction } from "@/shared/note-ai";
import { runNoteAi, transcribeVoiceNote } from "@/lib/note-ai";
import { loadHist, recordVersion } from "@/lib/note-history";
import { versionsOf, type Version } from "@/shared/note-history";
import { attachFile, attachSketch, dropAtt, loadAtts, saveAttachmentToPhone } from "@/lib/note-attachments";
import { attachmentsOf, kindOf, type NoteAtt } from "@/shared/note-attachments";
import { ResumePill } from "@/components/resume-pill";
import { useResume } from "@/lib/position";
import { NAV_PAD } from "@/constants/nav";
import { touched } from "@/lib/calm";
import { LOOK } from "@/constants/look";
import { copyText } from "@/lib/clipboard";
import { nativeSttAvailable, startNativeStt, type NativeSession } from "@/lib/native-stt";
import { notesChanged } from "@/lib/notes-events";
import { typingLag } from "@/lib/tap-lag";
import { addNote, addTask, binNote, kv, setNoteState, setNotesPrivate, updateNote } from "@/lib/storage";
import type { NoteItem } from "@/shared/backup";
import { headings, insertBlock, onTyping, toggleCheck, toggleInline, toggleLine, type LineKind, type Sel } from "@/shared/note-format";
import { TEXT_PX, type NotesPrefs } from "@/shared/notes-prefs";
import { allTags, backlinks, hasShortcut, notebookIdOf, resolveLink, toggleShortcut, withoutTag, withTag, type NbState } from "@/shared/notebooks";
import { noteTitle } from "@/shared/notes";
import { shareNotesFile } from "@/lib/note-share";
import type { SharePart } from "@/shared/note-share";

type Menu = null | "style" | "insert";
type Pick = null | "notebook" | "tag" | "link" | "toc" | "tools" | "ai" | "result" | "task" | "history";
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
  const [aiOut, setAiOut] = useState<{ action: NoteAiAction; text: string; error?: string } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [dueChoice, setDueChoice] = useState<DueChoice>("tomorrow");
  const [high, setHigh] = useState(false);
  const [versions, setVersions] = useState<Version[]>([]);
  const [atts, setAtts] = useState<NoteAtt[]>([]);
  const [overlay, setOverlay] = useState<null | "voice" | { sketch: string | undefined }>(null);
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;
  const { width: screenW } = useWindowDimensions();
  const [linkQuery, setLinkQuery] = useState("");
  const scroller = useRef<ScrollView>(null);
  const saveAll = async () => {
    setPick(null);
    const list = atts.filter((a) => a.kind !== "sketch");
    let ok = 0;
    let last = "";
    for (let i = 0; i < list.length; i++) {
      const r = await saveAttachmentToPhone(list[i], title, i);
      if (r.ok) ok++;
      else last = r.error;
    }
    appAlert(ok ? `Saved ${ok} file${ok === 1 ? "" : "s"}` : "Could not save", ok ? "They are in Downloads, in the Diablo folder. You can find them in Files." : last);
  };
  const resume = useResume(note ? `note:${note.id}` : null, (y) => scroller.current?.scrollTo({ y, animated: false }));
  const bodyY = useRef(0);
  // While typing, Android can scroll the page to the bottom by itself. Remember a safe spot and undo any sudden jump that is not the person scrolling.
  const safeY = useRef(0);
  const dragging = useRef(false);
  const typedAt = useRef(0);
  const dragTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const headY = useRef<Record<number, number>>({});
  const [editing, setEditing] = useState(!note);
  // The cursor spot is only remembered, never drawn: moving the cursor must not redraw the whole note.
  const selRef = useRef({ start: 0, end: 0 });
  // Only set while we move the cursor ourselves (after a list item, an undo...); typing leaves the cursor to the phone.
  const [forced, setForced] = useState<{ start: number; end: number } | undefined>(undefined);
  const place = (start: number, end: number) => ((selRef.current = { start, end }), setForced({ start, end }));
  const [menu, setMenu] = useState<Menu>(null);
  const [keys, setKeys] = useState(false);
  const [copied, setCopied] = useState(false);
  const savedId = useRef<string | null>(note?.id ?? null);
  const lockedNow = Boolean(notes.find((n) => n.id === savedId.current)?.locked);
  const toggleLock = async () => {
    const r = await askUnlock(lockedNow ? "Unlock this note" : "Lock this note");
    if (r !== "ok") {
      const m = lockMessage(r);
      if (m) appAlert("Lock", m);
      return;
    }
    await setNoteState(kv, savedId.current!, lockedNow ? "unlock" : "lock");
    setPick(null);
    notesChanged();
    onDone();
  };
  const privateNow = Boolean(notes.find((n) => n.id === savedId.current)?.private);
  const togglePrivate = async () => {
    await setNotesPrivate(kv, [savedId.current!], !privateNow);
    setPick(null);
    notesChanged();
    onDone();
  };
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
      if (savedId.current) void recordVersion(kv, savedId.current, { title: t, text: body });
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
    hist.current = [...hist.current.slice(0, at.current + 1), t].slice(-1_000_000);
    at.current = hist.current.length - 1;
  };
  const apply = (next: Sel) => {
    setText(next.text);
    place(next.start, next.end);
    pushHistory(next.text);
    touch();
  };
  const onSelect = (e: { nativeEvent: { selection: { start: number; end: number } } }) => {
    selRef.current = e.nativeEvent.selection;
    setForced((f) => (f === undefined ? f : undefined));
  };
  const onChange = (t: string) => {
    typedAt.current = Date.now();
    typingLag(text.length);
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

  const askFormat = (parts: SharePart[]) =>
    appAlert("Share as a file", "Pick the file type.", [
      { text: "Text (.txt)", onPress: () => void shareNotesFile(parts, "txt").then((r) => { if (!r.ok && r.reason) appAlert("Not shared", r.reason); }) },
      { text: "Markdown (.md)", onPress: () => void shareNotesFile(parts, "md").then((r) => { if (!r.ok && r.reason) appAlert("Not shared", r.reason); }) },
      { text: "Cancel", style: "cancel" },
    ]);
  const cur = (): Sel => ({ text, start: Math.min(selRef.current.start, text.length), end: Math.min(selRef.current.end, text.length) });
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
  /** Reading a note: one tap does nothing (so scrolling never opens the keyboard); a quick second tap starts editing. */
  const lastTap = useRef(0);
  const tapEdit = (ln?: unknown) => {
    const now = Date.now();
    if (now - lastTap.current < 400) {
      lastTap.current = 0;
      startEdit(ln);
    } else lastTap.current = now;
  };
  /** Start editing with the cursor at the end of that line. */
  const startEdit = (ln?: unknown) => {
    if (typeof ln === "number") {
      const rows = text.split("\n");
      let off = 0;
      for (let i = 0; i < ln && i < rows.length; i++) off += rows[i].length + 1;
      off += rows[Math.min(ln, rows.length - 1)]?.length ?? 0;
      place(Math.min(off, text.length), Math.min(off, text.length));
    }
    setEditing(true);
    setTimeout(() => bodyRef.current?.focus(), 80);
  };

  // Dictation: speak and the words are typed into the note where the cursor is, live, like Claude's microphone.
  const [dictating, setDictating] = useState(false);
  const dictSession = useRef<NativeSession | null>(null);
  const dictBase = useRef({ before: "", after: "" });
  useEffect(() => () => { try { dictSession.current?.abort(); } catch { /* ignore */ } }, []);
  const toggleDictation = async () => {
    if (dictSession.current) { dictSession.current.stop(); return; }
    if (!nativeSttAvailable()) { appAlert("Dictation", "This phone has no speech service available. Check Android Settings > Google > Speech."); return; }
    const at = editing ? Math.min(selRef.current.end, text.length) : text.length;
    dictBase.current = { before: text.slice(0, at), after: text.slice(at) };
    if (!editing) setEditing(true);
    const join = (spoken: string) => {
      const { before, after } = dictBase.current;
      const lead = before && !/\s$/.test(before) ? " " : "";
      const trail = after && !/^\s/.test(after) ? " " : "";
      const head = before + lead + spoken;
      return { text: head + trail + after, caret: head.length };
    };
    setDictating(true);
    const end = (spoken: string) => {
      dictSession.current = null;
      setDictating(false);
      if (!spoken) return;
      const j = join(spoken);
      setText(j.text);
      latest.current.text = j.text;
      place(j.caret, j.caret);
      pushHistory(j.text);
      touch();
    };
    const sess = await startNativeStt({
      patientMs: 15000,
      onPartial: (t) => { const j = join(t); setText(j.text); latest.current.text = j.text; dirty.current = true; },
      onFinal: (t) => end(t),
      onError: (m, code) => { dictSession.current = null; setDictating(false); if (code !== "no-speech" && code !== "speech-timeout") appAlert("Dictation", m); touch(); },
    });
    if (sess) dictSession.current = sess;
    else setDictating(false);
  };

  const main: Tool[] = [
    { icon: "text-fields", label: "Text style", run: () => setMenu(menu === "style" ? null : "style"), active: menu === "style" },
    { icon: "format-bold", label: "Bold", run: () => inline("**") },
    { icon: "format-italic", label: "Italic", run: () => inline("*") },
    { icon: "format-list-bulleted", label: "Bullet list", run: () => line("bullet") },
    { icon: "check-box", label: "Checklist", run: () => line("check") },
    { icon: dictating ? "stop" : "mic", label: dictating ? "Stop dictating" : "Dictate", run: () => void toggleDictation(), active: dictating },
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
    if (note) void recordVersion(kv, note.id, { title: (note.title ?? "").trim(), text: note.text });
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
      appAlert("Could not attach", e instanceof Error ? e.message : "Please try again.");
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
      appAlert("No note called that", `Make a new note called “${title}”?`, [
        { text: "Cancel", style: "cancel" },
        { text: "Make it", onPress: () => void addNote(kv, "", title, { notebook }).then((n) => (notesChanged(), save().then(() => onOpenNote(n.id)))) },
      ]);
    }
  };
  const linkChoices = (linkQuery.trim() ? notes.filter((n) => !n.deletedAt && !n.erased && noteTitle(n).toLowerCase().includes(linkQuery.trim().toLowerCase())) : notes.filter((n) => !n.deletedAt && !n.erased)).filter((n) => n.id !== savedId.current);
  const runAi = async (action: NoteAiAction, lang?: string) => {
    setPick("result");
    setAiBusy(true);
    setAiOut({ action, text: "" });
    const r = await runNoteAi(action, text, lang);
    setAiBusy(false);
    setAiOut(r.ok ? { action, text: r.text } : { action, text: "", error: r.error });
  };
  const applyText = (next: string) => {
    setText(next);
    latest.current.text = next;
    touch();
    setPick(null);
  };
  const makeTasks = async (titles: string[]) => {
    const due = dueDateFor(dueChoice);
    for (const t of titles) await addTask(kv, t, undefined, { ...(due ? { dueDate: due } : {}), ...(high ? { critical: true } : {}), source: "note" });
    void import("@/lib/reminders").then((m) => m.rescheduleReminders(kv)).catch(() => undefined);
    setPick(null);
    appAlert(titles.length === 1 ? "Task added" : `${titles.length} tasks added`, due ? `Diablo will remind you before ${due}.` : "It is in your task list.");
  };
  const openHistory = async () => {
    setVersions(savedId.current ? versionsOf(await loadHist(kv), savedId.current) : []);
    setPick("history");
  };
  const transcribe = async (a: NoteAtt) => {
    const r = await transcribeVoiceNote(a.uri);
    if (!r.ok) return appAlert("Could not write it out", r.error);
    const next = `${text.trim()}${text.trim() ? "\n\n" : ""}${r.text}`;
    setText(next);
    latest.current.text = next;
    touch();
  };
  const fullText = `${title.trim() ? `${title.trim()}\n\n` : ""}${text}`;

  const chipsRow = (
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
  );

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
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="More actions" onPress={() => setPick("tools")} style={styles.iconBtn}>
            <MaterialIcons name="more-vert" size={24} color={LOOK.soft} />
          </Pressable>
        </View>
      </View>

      {editing ? (
        <View style={{ flex: 1, paddingBottom: 4 }}>
          <TextInput value={title} onChangeText={(v) => (setTitle(v), touch())} placeholder="Title" placeholderTextColor={LOOK.faint} style={[styles.title, { fontSize: Math.round(size * 1.7), maxHeight: 96 }]} multiline />
          {note?.updatedAt || note?.createdAt ? <Text style={styles.when}>{when(note.updatedAt ?? note.createdAt)}</Text> : null}
          {chipsRow}
          <TextInput
            ref={bodyRef}
            value={text}
            onChangeText={onChange}
            selection={forced}
            onSelectionChange={onSelect}
            placeholder="Start writing…"
            placeholderTextColor={LOOK.faint}
            style={[styles.body, { flex: 1, minHeight: 120, fontSize: size, lineHeight: Math.round(size * 1.5) }]}
            multiline
            textAlignVertical="top"
            autoFocus={!note}
          />
          {atts.length ? (
            <View style={{ maxHeight: 110 }}>
              <ScrollView keyboardShouldPersistTaps="handled">
                <NoteAttachments items={atts} width={screenW - 40} noteTitle={title} onRemove={(a) => void dropAtt(kv, savedId.current!, a.id).then(reloadAtts)} onDraw={(a) => setOverlay({ sketch: a.uri })} onTranscribe={(a) => void transcribe(a)} />
              </ScrollView>
            </View>
          ) : null}
        </View>
      ) : (
      <ScrollView
        ref={scroller}
        onScroll={(e) => {
          touched();
          const y = e.nativeEvent.contentOffset.y;
          if (editing && !dragging.current && Date.now() - typedAt.current < 900 && Math.abs(y - safeY.current) > 160) {
            scroller.current?.scrollTo({ y: safeY.current, animated: false });
            return;
          }
          safeY.current = y;
          resume.onScroll(e);
        }}
        onScrollBeginDrag={() => { dragging.current = true; if (dragTimer.current) clearTimeout(dragTimer.current); }}
        onScrollEndDrag={() => { if (dragTimer.current) clearTimeout(dragTimer.current); dragTimer.current = setTimeout(() => { dragging.current = false; }, 500); }}
        onMomentumScrollEnd={() => { dragging.current = false; }}
        scrollEventThrottle={80}
        onContentSizeChange={(w, h) => { if (!editing) resume.onContentSizeChange(w, h); }} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 96 }}>
        {editing ? (
          <TextInput value={title} onChangeText={(v) => (setTitle(v), touch())} placeholder="Title" placeholderTextColor={LOOK.faint} style={[styles.title, { fontSize: Math.round(size * 1.7) }]} multiline />
        ) : (
          <Pressable accessibilityRole="button" onPress={prefs.editProtect ? undefined : () => tapEdit()}>
            <Text style={[styles.title, { fontSize: Math.round(size * 1.7) }]}>{title.trim() || (note ? "Untitled" : "")}</Text>
          </Pressable>
        )}
        {note?.updatedAt || note?.createdAt ? <Text style={styles.when}>{when(note.updatedAt ?? note.createdAt)}</Text> : null}
        {chipsRow}
        {editing ? (
          <TextInput
            ref={bodyRef}
            value={text}
            onChangeText={onChange}
            selection={forced}
            onSelectionChange={onSelect}
            placeholder="Start writing…"
            placeholderTextColor={LOOK.faint}
            style={[styles.body, { fontSize: size, lineHeight: Math.round(size * 1.5) }]}
            multiline
            scrollEnabled={false}
            textAlignVertical="top"
            autoFocus={!note}
          />
        ) : (
          <View onLayout={(e) => (bodyY.current = e.nativeEvent.layout.y)} style={{ minHeight: 200, marginTop: 8 }}>
            {text.trim() ? (
              <NoteBody
                text={text}
                size={size}
                collapsible
                onTapLine={prefs.editProtect ? undefined : tapEdit}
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
              <Text style={{ color: LOOK.faint, fontSize: size }} onPress={prefs.editProtect ? undefined : () => tapEdit()}>This note is empty. Double-tap to write.</Text>
            )}
            {prefs.editProtect ? null : <Pressable accessibilityRole="button" accessibilityLabel="Write at the end" onPress={() => tapEdit(text.split("\n").length - 1)} style={{ minHeight: 140 }} />}
          </View>
        )}
        <NoteAttachments items={atts} width={screenW - 40} noteTitle={title} onRemove={(a) => void dropAtt(kv, savedId.current!, a.id).then(reloadAtts)} onDraw={(a) => setOverlay({ sketch: a.uri })} onTranscribe={(a) => void transcribe(a)} />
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
      )}
      <ResumePill show={resume.resumed} bottom={NAV_PAD + 24} onStartOver={resume.startOver} />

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
        <SheetFrame title={{ notebook: "Move to notebook", tag: "Add a tag", link: "Link to a note", toc: "Contents", tools: "This note", ai: "AI helper", result: aiOut ? AI_LABELS[aiOut.action] : "", task: "Make a task", history: "Earlier versions" }[pick]} onClose={() => setPick(null)}>
          {pick === "tools" ? (
            <>
              {[
                { icon: "task-alt", label: "Make a task or reminder", run: () => setPick("task") },
                ...(privateNow ? [] : [{ icon: "auto-awesome", label: "AI helper (tidy, summarise, translate)", run: () => setPick("ai") }]),
                ...(atts.some((a) => a.kind !== "sketch") ? [{ icon: "download", label: "Save all attachments to phone", run: () => void saveAll() }] : []),
                { icon: "history", label: "Earlier versions", run: () => void openHistory() },
                ...(privateNow ? [] : [{ icon: "share", label: "Share", run: () => (setPick(null), void Share.share({ message: fullText })) }]),
                ...(privateNow ? [] : [{ icon: "description", label: "Share as a text file (for an AI)", run: () => (setPick(null), askFormat([{ title, text, tags: note?.tags }])) }]),
                { icon: copied ? "check" : "content-copy", label: "Copy text", run: () => void copyText(fullText).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500))) },
                ...(savedId.current
                  ? [
                      { icon: privateNow ? "remove-moderator" : "shield", label: privateNow ? "Make not private" : "Make private (never leaves this phone)", run: () => void togglePrivate() },
                      { icon: lockedNow ? "lock-open" : "lock-outline", label: lockedNow ? "Unlock this note" : "Lock this note", run: () => void toggleLock() },
                      { icon: "archive", label: "Archive note", run: () => void setNoteState(kv, savedId.current!, "archive").then(() => (setPick(null), notesChanged(), onDone())) },
                    ]
                  : []),
                ...(savedId.current
                  ? [{ icon: "delete-outline", label: "Delete note", run: () => (setPick(null), appAlert("Delete?", "This note will go to the recycle bin, where it stays for 30 days.", [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => void binNote(kv, savedId.current!).then(() => (notesChanged(), onDone())) }])) }]
                  : []),
              ].map((r) => (
                <Pressable key={r.label} android_disableSound accessibilityRole="button" onPress={r.run} style={styles.linkRow}>
                  <MaterialIcons name={r.icon as never} size={22} color={r.label === "Delete note" ? LOOK.danger : LOOK.soft} />
                  <Text style={[styles.menuText, r.label === "Delete note" && { color: LOOK.danger }]}>{r.label}</Text>
                </Pressable>
              ))}
            </>
          ) : null}
          {pick === "ai" ? (
            <>
              {(["tidy", "summary", "actions"] as const).map((a) => (
                <Pressable key={a} android_disableSound accessibilityRole="button" onPress={() => void runAi(a)} style={styles.linkRow}>
                  <Text style={styles.menuText}>{AI_LABELS[a]}</Text>
                </Pressable>
              ))}
              <Text style={[styles.when, { marginTop: 8 }]}>TRANSLATE TO</Text>
              <View style={styles.chips}>
                {LANGS.map((l) => (
                  <Pressable key={l} android_disableSound accessibilityRole="button" onPress={() => void runAi("translate", l)} style={styles.chip}>
                    <Text style={styles.chipText}>{l}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
          {pick === "result" && aiOut ? (
            aiBusy ? (
              <Text style={styles.menuText}>Working on it…</Text>
            ) : aiOut.error ? (
              <Text style={[styles.menuText, { color: LOOK.danger }]}>{aiOut.error}</Text>
            ) : (
              <>
                <ScrollView style={{ maxHeight: 260 }}>
                  <Text style={styles.menuText} selectable>{aiOut.text}</Text>
                </ScrollView>
                <View style={styles.chips}>
                  {aiOut.action === "tidy" || aiOut.action === "translate" ? (
                    <Pressable android_disableSound accessibilityRole="button" onPress={() => applyText(aiOut.text)} style={styles.chip}>
                      <Text style={styles.chipText}>Replace my note</Text>
                    </Pressable>
                  ) : null}
                  <Pressable android_disableSound accessibilityRole="button" onPress={() => applyText(`${text.trim()}\n\n${aiOut.text}`)} style={styles.chip}>
                    <Text style={styles.chipText}>Add below my note</Text>
                  </Pressable>
                  {aiOut.action === "actions" && actionLines(aiOut.text).length ? (
                    <Pressable android_disableSound accessibilityRole="button" onPress={() => (setPick("task"), setAiOut({ ...aiOut }))} style={styles.chip}>
                      <Text style={styles.chipText}>Make tasks</Text>
                    </Pressable>
                  ) : null}
                </View>
              </>
            )
          ) : null}
          {pick === "task" ? (
            <>
              <Text style={styles.when}>DUE</Text>
              <View style={styles.chips}>
                {(Object.keys(DUE_LABELS) as DueChoice[]).map((d) => (
                  <Pressable key={d} android_disableSound accessibilityRole="button" onPress={() => setDueChoice(d)} style={[styles.chip, dueChoice === d && { backgroundColor: LOOK.accent }]}>
                    <Text style={[styles.chipText, dueChoice === d && { color: LOOK.card }]}>{DUE_LABELS[d]}</Text>
                  </Pressable>
                ))}
                <Pressable android_disableSound accessibilityRole="button" onPress={() => setHigh(!high)} style={[styles.chip, high && { backgroundColor: LOOK.danger }]}>
                  <Text style={[styles.chipText, high && { color: LOOK.card }]}>High priority</Text>
                </Pressable>
              </View>
              <Pressable android_disableSound accessibilityRole="button" onPress={() => void makeTasks([noteTitle({ title, text } as NoteItem)])} style={styles.linkRow}>
                <MaterialIcons name="task-alt" size={22} color={LOOK.accent} />
                <Text style={styles.menuText} numberOfLines={1}>This note: {noteTitle({ title, text } as NoteItem)}</Text>
              </Pressable>
              {(aiOut?.action === "actions" && actionLines(aiOut.text).length ? actionLines(aiOut.text) : openChecks(text)).length ? (
                <Pressable android_disableSound accessibilityRole="button" onPress={() => void makeTasks(aiOut?.action === "actions" && actionLines(aiOut.text).length ? actionLines(aiOut.text) : openChecks(text))} style={styles.linkRow}>
                  <MaterialIcons name="checklist" size={22} color={LOOK.accent} />
                  <Text style={styles.menuText}>{aiOut?.action === "actions" && actionLines(aiOut.text).length ? "The action items the AI found" : "Each unchecked box in this note"}</Text>
                </Pressable>
              ) : null}
            </>
          ) : null}
          {pick === "history" ? (
            versions.length > 1 ? (
              <ScrollView style={{ maxHeight: 360 }}>
                {versions.slice(1).map((v) => (
                  <Pressable key={v.at} android_disableSound accessibilityRole="button" onPress={() => appAlert("Go back to this version?", "Your current text is kept as another version, so you can come back.", [{ text: "Cancel", style: "cancel" }, { text: "Restore", onPress: () => { void recordVersion(kv, savedId.current!, { title, text }); setTitle(v.title); latest.current.title = v.title; applyText(v.text); } }])} style={{ paddingVertical: 8 }}>
                    <Text style={styles.menuText}>{new Date(v.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</Text>
                    <Text style={styles.chipText} numberOfLines={2}>{v.text.replace(/\s+/g, " ").slice(0, 120)}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : (
              <Text style={styles.chipText}>No earlier versions yet. They appear as you edit this note.</Text>
            )
          ) : null}
          {pick === "notebook" ? <NotebookList nb={nb} notes={notes} current={notebookIdOf({ notebook }, nb)} onPick={(id) => (setBook(id), setPick(null))} /> : null}
          {pick === "tag" ? (
            <>
              <TextEntry placeholder="Tag name" button="Add" onSubmit={(v) => (setTagList(withTag(tags, v)), setPick(null))} />
              <View style={styles.chips}>
                {allTags(notes).filter((x) => !tags.some((t) => t.toLowerCase() === x.tag.toLowerCase())).map((x) => (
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

      {!editing ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Dictate into this note" onPress={() => void toggleDictation()} style={[styles.fab, { backgroundColor: LOOK.card, borderColor: LOOK.line, borderWidth: 1, right: 72 }]}>
          <MaterialIcons name="mic" size={26} color={LOOK.accent} />
        </Pressable>
      ) : null}

      {!editing ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Edit note" onPress={() => startEdit()} style={styles.fab}>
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
