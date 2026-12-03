import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, BackHandler, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";

import { NoteBody } from "@/components/note-body";
import { LOOK } from "@/constants/look";
import { copyText } from "@/lib/clipboard";
import { notesChanged } from "@/lib/notes-events";
import { addNote, binNote, kv, updateNote } from "@/lib/storage";
import type { NoteItem } from "@/shared/backup";
import { insertBlock, onTyping, toggleCheck, toggleInline, toggleLine, type LineKind, type Sel } from "@/shared/note-format";
import { TEXT_PX, type NotesPrefs } from "@/shared/notes-prefs";

type Menu = null | "style" | "insert";
type Tool = { icon: React.ComponentProps<typeof MaterialIcons>["name"]; label: string; run: () => void; active?: boolean; off?: boolean };

const when = (iso?: string) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
};

/** One note: read it nicely formatted, tap to edit with the toolbar. Saves by itself. */
export function NoteEditor({ note, prefs, onDone }: { note: NoteItem | null; prefs: NotesPrefs; onDone: () => void }) {
  const [title, setTitle] = useState(note?.title ?? "");
  const [text, setText] = useState(note?.text ?? "");
  const [pinned, setPinned] = useState(Boolean(note?.pinned));
  const [editing, setEditing] = useState(!note);
  const [sel, setSel] = useState({ start: 0, end: 0 });
  // Only set while we move the cursor ourselves (after a list item, an undo...); typing leaves the cursor to the phone.
  const [forced, setForced] = useState<{ start: number; end: number } | undefined>(undefined);
  const place = (start: number, end: number) => (setSel({ start, end }), setForced({ start, end }));
  const [menu, setMenu] = useState<Menu>(null);
  const [keys, setKeys] = useState(false);
  const [copied, setCopied] = useState(false);
  const savedId = useRef<string | null>(note?.id ?? null);
  const latest = useRef({ title, text, pinned });
  latest.current = { title, text, pinned };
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
      const { title: ti, text: te, pinned: pi } = latest.current;
      const t = ti.trim();
      const body = te.trim();
      if (!savedId.current) {
        if (!t && !body) return;
        const n = await addNote(kv, body, t || undefined);
        savedId.current = n.id;
        if (pi) await updateNote(kv, n.id, { pinned: true });
      } else {
        await updateNote(kv, savedId.current, { title: t, text: body, pinned: pi });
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
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (menuRef.current) setMenu(null);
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
  const insertTools: Tool[] = [
    { icon: "format-list-numbered", label: "Numbered list", run: () => line("number") },
    { icon: "horizontal-rule", label: "Divider", run: () => block("hr") },
    { icon: "code", label: "Code block", run: () => block("code") },
    { icon: "table-chart", label: "Table", run: () => block("table") },
  ];

  const fullText = `${title.trim() ? `${title.trim()}\n\n` : ""}${text}`;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={Platform.OS === "android" ? 12 : 0}>
      <View style={styles.header}>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back to notes" onPress={() => void back()} style={styles.iconBtn}>
          <MaterialIcons name="arrow-back" size={26} color={LOOK.accent} />
        </Pressable>
        <View style={{ flexDirection: "row", gap: 4 }}>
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

      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 96 }}>
        {editing ? (
          <TextInput value={title} onChangeText={(v) => (setTitle(v), touch())} placeholder="Title" placeholderTextColor={LOOK.faint} style={[styles.title, { fontSize: Math.round(size * 1.7) }]} multiline maxLength={200} />
        ) : (
          <Pressable accessibilityRole="button" onPress={prefs.editProtect ? undefined : startEdit}>
            <Text style={[styles.title, { fontSize: Math.round(size * 1.7) }]}>{title.trim() || (note ? "Untitled" : "")}</Text>
          </Pressable>
        )}
        {note?.updatedAt || note?.createdAt ? <Text style={styles.when}>{when(note.updatedAt ?? note.createdAt)}</Text> : null}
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
          <Pressable accessibilityRole="button" accessibilityLabel="Edit note" onPress={prefs.editProtect ? undefined : startEdit} style={{ minHeight: 200, marginTop: 8 }}>
            {text.trim() ? (
              <NoteBody
                text={text}
                size={size}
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
      </ScrollView>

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
  menuText: { color: LOOK.ink, fontSize: 14 },
});
