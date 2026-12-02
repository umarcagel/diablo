import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { LOOK } from "@/constants/look";
import { SCREEN_PANEL } from "@/constants/screen";
import { openItem, trashItem } from "@/lib/files-api";
import { searchEverything, type EverythingResult } from "@/lib/phone-search";
import { kv } from "@/lib/storage";
import { docKind } from "@/shared/docs";
import { ICONS, isArchive, kindOf } from "@/shared/files";
import { formatBytes } from "@/shared/phone-format";
import { coverageLine, type SearchHit, type SearchOptions, type SearchPlace, type SearchSort, type SearchWhere } from "@/shared/phone-search";
import { DocViewer } from "./doc-viewer";
import { FileViewer, type ViewItem } from "./file-viewer";

type Scope = "everything" | "files" | "notes" | "tasks";
const SCOPES: { id: Scope; label: string }[] = [
  { id: "everything", label: "Everything" },
  { id: "files", label: "Files" },
  { id: "notes", label: "Notes" },
  { id: "tasks", label: "Tasks" },
];
const KINDS: { id: string; label: string }[] = [
  { id: "any", label: "All types" },
  { id: "image", label: "Pictures" },
  { id: "video", label: "Videos" },
  { id: "audio", label: "Audio" },
  { id: "document", label: "Documents" },
  { id: "apk", label: "Apps" },
  { id: "archive", label: "Archives" },
];
const PLACES: { id: SearchPlace; label: string }[] = [
  { id: "any", label: "Everywhere" },
  { id: "phone", label: "Phone" },
  { id: "card", label: "Memory card" },
];
const WHERES: { id: SearchWhere; label: string }[] = [
  { id: "all", label: "Names and contents" },
  { id: "name", label: "Names only" },
  { id: "content", label: "Inside files" },
];
const SORTS: { id: SearchSort; label: string }[] = [
  { id: "best", label: "Best match" },
  { id: "new", label: "Newest" },
  { id: "big", label: "Biggest" },
  { id: "name", label: "A to Z" },
];
const AGES: { id: number; label: string }[] = [
  { id: 0, label: "Any time" },
  { id: 7, label: "7 days" },
  { id: 30, label: "30 days" },
  { id: 365, label: "This year" },
];

function Chips<T extends string | number>({ items, value, onPick }: { items: { id: T; label: string }[]; value: T; onPick: (v: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      {items.map((c) => (
        <Pressable key={String(c.id)} accessibilityRole="button" onPress={() => onPick(c.id)} style={[styles.chip, value === c.id && styles.chipOn]}>
          <Text style={[styles.chipText, value === c.id && styles.chipTextOn]}>{c.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** One place to search the whole phone: files by name and contents, notes and tasks. */
export function UniversalSearch({ onClose, onOpenNotes, onOpenTasks }: { onClose: () => void; onOpenNotes: () => void; onOpenTasks: () => void }) {
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<Scope>("everything");
  const [kind, setKind] = useState("any");
  const [place, setPlace] = useState<SearchPlace>("any");
  const [where, setWhere] = useState<SearchWhere>("all");
  const [sort, setSort] = useState<SearchSort>("best");
  const [days, setDays] = useState(0);
  const [more, setMore] = useState(false);
  const [res, setRes] = useState<EverythingResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [viewer, setViewer] = useState<{ items: ViewItem[]; index: number } | null>(null);
  const [docView, setDocView] = useState<{ path: string; name: string } | null>(null);
  const [note, setNote] = useState("");
  const ticket = useRef(0);

  const opts: SearchOptions = useMemo(() => ({ q, kind, place, where, sort, days, limit: 60 }), [q, kind, place, where, sort, days]);
  const filtering = kind !== "any" || days > 0 || place !== "any";

  const run = useCallback(async () => {
    const my = ++ticket.current;
    if (!q.trim() && !filtering) {
      setRes(null);
      setBusy(false);
      return;
    }
    setBusy(true);
    try {
      const r = await searchEverything(kv, opts, scope);
      if (my === ticket.current) setRes(r);
    } finally {
      if (my === ticket.current) setBusy(false);
    }
  }, [q, filtering, opts, scope]);

  useEffect(() => {
    const t = setTimeout(() => void run(), 280);
    return () => clearTimeout(t);
  }, [run]);

  const files = res?.files?.items ?? [];

  const openHit = (h: SearchHit) => {
    const item = { path: h.path, name: h.name, dir: false, size: h.size, modified: h.modified };
    if (isArchive(h.name)) {
      void openItem(h.path, false);
      return;
    }
    if (docKind(h.name)) return setDocView({ path: h.path, name: h.name });
    const vk = kindOf(item);
    if (vk === "image" || vk === "video" || vk === "audio") {
      const sib = files.filter((x) => kindOf({ path: x.path, name: x.name, dir: false, size: x.size, modified: x.modified }) === vk);
      const at = Math.max(0, sib.findIndex((x) => x.path === h.path));
      const from = Math.max(0, at - 30);
      setViewer({ items: sib.slice(from, at + 31).map((x) => ({ path: x.path, name: x.name })), index: at - from });
      return;
    }
    const r = openItem(h.path, false);
    if (!r.ok) setNote(r.error ?? "No app on the phone can open that.");
  };

  const remove = (path: string, then: () => void) =>
    Alert.alert("Delete?", `“${path.split("/").pop()}” will go to the recycle folder, where it stays for 30 days.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          if (trashItem(path).ok) {
            setRes((cur) => (cur && cur.files ? { ...cur, files: { ...cur.files, items: cur.files.items.filter((i) => i.path !== path) } } : cur));
            setNote("Moved to the recycle folder.");
          }
          then();
        },
      },
    ]);

  const nothing = res && !files.length && !res.notes.length && !res.tasks.length;

  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.backBtn}>
          <MaterialIcons name="arrow-back" size={26} color={LOOK.accent} />
        </Pressable>
        <View style={styles.box}>
          <MaterialIcons name="search" size={20} color={LOOK.muted} />
          <TextInput
            autoFocus
            value={q}
            onChangeText={setQ}
            placeholder="Search files, notes and tasks"
            placeholderTextColor={LOOK.faint}
            returnKeyType="search"
            onSubmitEditing={() => void run()}
            style={styles.input}
          />
          {q ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setQ("")}>
              <MaterialIcons name="close" size={20} color={LOOK.muted} />
            </Pressable>
          ) : null}
        </View>
      </View>
      <Chips items={SCOPES} value={scope} onPick={setScope} />
      {scope !== "notes" && scope !== "tasks" ? <Chips items={KINDS} value={kind} onPick={setKind} /> : null}
      <Pressable accessibilityRole="button" onPress={() => setMore(!more)} style={styles.moreRow}>
        <Text style={styles.moreText}>{more ? "Fewer filters" : "More filters"}</Text>
        <MaterialIcons name={more ? "expand-less" : "expand-more"} size={20} color={LOOK.muted} />
      </Pressable>
      {more ? (
        <View style={{ gap: 4 }}>
          <Chips items={PLACES} value={place} onPick={setPlace} />
          <Chips items={WHERES} value={where} onPick={setWhere} />
          <Chips items={AGES} value={days} onPick={setDays} />
          <Chips items={SORTS} value={sort} onPick={setSort} />
        </View>
      ) : null}
      <Text style={styles.hint}>Tip: use “quotes” for an exact phrase and a minus sign to leave a word out, like invoice -draft.</Text>
      {note ? <Text style={styles.hint}>{note}</Text> : null}
      {busy && !res ? <Text style={styles.hint}>Searching…</Text> : null}
      {nothing ? <Text style={styles.empty}>Nothing found.{res?.files ? `\n${coverageLine(res.files)}` : ""}</Text> : null}
      <FlatList
        data={files}
        keyExtractor={(h) => h.path}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          res && (res.notes.length || res.tasks.length) ? (
            <View style={{ gap: 8 }}>
              {res.notes.length ? <Text style={styles.group}>Notes ({res.notes.length})</Text> : null}
              {res.notes.map((n) => (
                <Pressable key={n.id} accessibilityRole="button" onPress={onOpenNotes} style={styles.row}>
                  <MaterialIcons name="sticky-note-2" size={24} color={LOOK.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name} numberOfLines={1}>{n.title}</Text>
                    <Text style={styles.snippet} numberOfLines={2}>{n.snippet}</Text>
                  </View>
                </Pressable>
              ))}
              {res.tasks.length ? <Text style={styles.group}>Tasks ({res.tasks.length})</Text> : null}
              {res.tasks.map((t) => (
                <Pressable key={t.id} accessibilityRole="button" onPress={onOpenTasks} style={styles.row}>
                  <MaterialIcons name="check-circle-outline" size={24} color={LOOK.accent} />
                  <Text style={[styles.name, { flex: 1 }]} numberOfLines={2}>{t.title}</Text>
                </Pressable>
              ))}
              {files.length ? <Text style={styles.group}>Files ({res.files?.totalMatches ?? files.length})</Text> : null}
            </View>
          ) : files.length ? (
            <Text style={styles.group}>Files ({res?.files?.totalMatches ?? files.length})</Text>
          ) : null
        }
        renderItem={({ item: h }) => (
          <Pressable accessibilityRole="button" onPress={() => openHit(h)} style={styles.row}>
            <MaterialIcons name={ICONS[kindOf({ path: h.path, name: h.name, dir: false, size: h.size, modified: h.modified })] as never} size={26} color={LOOK.folderDark} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name} numberOfLines={1}>{h.name}</Text>
              {h.snippet ? <Text style={styles.snippet} numberOfLines={2}>…{h.snippet}…</Text> : null}
              <Text style={styles.meta} numberOfLines={1}>{h.path.includes("/") ? h.path.slice(0, h.path.lastIndexOf("/")) : "Phone"} · {formatBytes(h.size)}{h.modified ? ` · ${new Date(h.modified).toLocaleDateString()}` : ""}{h.fuzzy ? " · close spelling" : ""}</Text>
            </View>
          </Pressable>
        )}
        ListFooterComponent={res?.files && files.length ? <Text style={styles.hint}>{coverageLine(res.files)}</Text> : null}
        contentContainerStyle={{ gap: 4, paddingBottom: 24 }}
      />
      {viewer ? (
        <FileViewer
          items={viewer.items}
          index={viewer.index}
          onClose={() => setViewer(null)}
          onShare={(p) => void openItem(p, true)}
          onOpenOther={(p) => void openItem(p, false)}
          onDelete={(p) => remove(p, () => setViewer(null))}
        />
      ) : null}
      {docView ? (
        <DocViewer
          path={docView.path}
          name={docView.name}
          onClose={() => setDocView(null)}
          onShare={() => void openItem(docView.path, true)}
          onOther={() => void openItem(docView.path, false)}
          onDelete={() => remove(docView.path, () => setDocView(null))}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  box: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, flex: 1, flexDirection: "row", gap: 8, paddingHorizontal: 12 },
  input: { color: LOOK.ink, flex: 1, fontSize: 16, paddingVertical: 10 },
  chips: { gap: 8, paddingVertical: 4 },
  chip: { backgroundColor: LOOK.chip, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipOn: { backgroundColor: LOOK.accent },
  chipText: { color: LOOK.ink, fontSize: 13 },
  chipTextOn: { color: LOOK.bg, fontWeight: "600" },
  moreRow: { alignItems: "center", alignSelf: "flex-start", flexDirection: "row", gap: 4, paddingVertical: 4 },
  moreText: { color: LOOK.muted, fontSize: 13 },
  hint: { color: LOOK.muted, fontSize: 12, lineHeight: 18, paddingVertical: 4 },
  empty: { color: LOOK.muted, fontSize: 14, lineHeight: 20, paddingVertical: 12 },
  group: { color: LOOK.accent, fontSize: 13, fontWeight: "700", letterSpacing: 1, paddingTop: 8, textTransform: "uppercase" },
  row: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 8 },
  name: { color: LOOK.ink, fontSize: 15 },
  snippet: { color: LOOK.muted, fontSize: 12, lineHeight: 17 },
  meta: { color: LOOK.faint, fontSize: 11 },
});
