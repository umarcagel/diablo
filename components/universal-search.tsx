import { FileIcon } from "@/components/art-icons";
import { appAlert } from "@/lib/app-alert";
import { ScreenFade } from "@/components/screen-fade";
import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, FlatList, StyleSheet, Text, TextInput, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { LOOK } from "@/constants/look";
import { SCREEN_PANEL } from "@/constants/screen";
import { fileUriFor, openItem, trashItem } from "@/lib/files-api";
import { isNoteFile, runNoteImport } from "@/lib/note-import";
import { DetailsSheet } from "./files-extras";
import { loadContacts } from "@/lib/people";
import { findApp, launchApp, openDialer } from "@/lib/phone-actions";
import { nativeBool } from "@/lib/phone-control";
import { matchPeople, matchSettings, type PersonHit, type SettingsHit } from "@/shared/quick-search";
import { DOWNLOAD_DIR, getFile, hasLink } from "@/lib/link";
import { findPc, searchPc, type PcHit } from "@/lib/pc-link";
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

/** Chips that wrap onto more lines, so everything fits the screen and nothing scrolls sideways. */
function Chips<T extends string | number>({ items, value, onPick }: { items: { id: T; label: string }[]; value: T; onPick: (v: T) => void }) {
  return (
    <View style={styles.chips}>
      {items.map((c) => (
        <Pressable key={String(c.id)} accessibilityRole="button" onPress={() => onPick(c.id)} style={[styles.chip, value === c.id && styles.chipOn]}>
          <Text style={[styles.chipText, value === c.id && styles.chipTextOn]}>{c.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A row of equal-width choices (always fits the screen). */
function Segments<T extends string>({ items, value, onPick }: { items: { id: T; label: string }[]; value: T; onPick: (v: T) => void }) {
  return (
    <View style={styles.segs}>
      {items.map((c) => (
        <Pressable key={c.id} accessibilityRole="button" onPress={() => onPick(c.id)} style={[styles.seg, value === c.id && styles.segOn]}>
          <Text numberOfLines={1} style={[styles.segText, value === c.id && styles.segTextOn]}>{c.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const RECENT_KEY = "diablo.search.recent.v1";
async function loadRecent(): Promise<string[]> {
  try {
    const v = JSON.parse((await kv.getItem(RECENT_KEY)) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 8) : [];
  } catch {
    return [];
  }
}
async function saveRecent(list: string[]): Promise<void> {
  try {
    await kv.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 8)));
  } catch {
    // recent searches are a convenience only
  }
}

/** One place to search the whole phone: files by name and contents, notes and tasks. */
export function UniversalSearch({ onClose, onOpenNotes, onOpenTasks, filesOnly = false, folder = "", onPick, onSend }: { onClose: () => void; /** Sends a found file to the other phone or PC. */ onSend?: (h: SearchHit) => void; onOpenNotes?: () => void; onOpenTasks?: () => void; filesOnly?: boolean; folder?: string; /** When given, tapping a file chooses it instead of opening it. */ onPick?: (h: SearchHit) => void }) {
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<Scope>(filesOnly ? "files" : "everything");
  const [inFolder, setInFolder] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const [kind, setKind] = useState("any");
  const [place, setPlace] = useState<SearchPlace>("any");
  const [where, setWhere] = useState<SearchWhere>("all");
  const [sort, setSort] = useState<SearchSort>("best");
  const [days, setDays] = useState(0);
  const [more, setMore] = useState(false);
  const [res, setRes] = useState<EverythingResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [viewer, setViewer] = useState<{ items: ViewItem[]; index: number } | null>(null);
  const [details, setDetails] = useState<string | null>(null);
  const [docView, setDocView] = useState<{ path: string; name: string } | null>(null);
  const [note, setNote] = useState("");
  const [quick, setQuick] = useState<{ settings: SettingsHit[]; apps: { label: string; pkg: string }[]; people: PersonHit[] }>({ settings: [], apps: [], people: [] });
  const contactsRef = useRef<Awaited<ReturnType<typeof loadContacts>> | null>(null);
  const ticket = useRef(0);

  const opts: SearchOptions = useMemo(() => ({ q, kind, place, where, sort, days, under: inFolder ? folder : "", limit: 60 }), [q, kind, place, where, sort, days, inFolder, folder]);
  const filtering = kind !== "any" || days > 0 || place !== "any" || inFolder;
  const activeFilters = (place !== "any" ? 1 : 0) + (where !== "all" ? 1 : 0) + (days > 0 ? 1 : 0) + (sort !== "best" ? 1 : 0) + (inFolder ? 1 : 0);

  useEffect(() => {
    void loadRecent().then(setRecent);
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  const remember = useCallback((text: string) => {
    const t = text.trim();
    if (t.length < 2) return;
    setRecent((cur) => {
      const next = [t, ...cur.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 8);
      void saveRecent(next);
      return next;
    });
  }, []);
  const forget = (text?: string) =>
    setRecent((cur) => {
      const next = text ? cur.filter((x) => x !== text) : [];
      void saveRecent(next);
      return next;
    });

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

  // Settings pages, apps and people answer as you type, next to files, notes and tasks.
  useEffect(() => {
    const t = q.trim();
    if (filesOnly || scope !== "everything" || t.length < 2) {
      setQuick({ settings: [], apps: [], people: [] });
      return;
    }
    let live = true;
    const id = setTimeout(async () => {
      try {
        if (!contactsRef.current) contactsRef.current = await loadContacts();
        const app = await findApp(t);
        if (!live) return;
        setQuick({ settings: matchSettings(t), apps: app ? [app] : [], people: matchPeople(contactsRef.current ?? [], t) });
      } catch {
        if (live) setQuick({ settings: matchSettings(t), apps: [], people: [] });
      }
    }, 220);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [q, scope, filesOnly]);
  const hasQuick = quick.settings.length + quick.apps.length + quick.people.length > 0;

  // The paired Windows PC answers too: its shared files and the notes it holds (including the other phones' notes).
  const [pcHits, setPcHits] = useState<{ pc: string; hits: PcHit[] }>({ pc: "", hits: [] });
  useEffect(() => {
    const t = q.trim();
    if (!hasLink() || filesOnly || scope !== "everything" || t.length < 3) { setPcHits({ pc: "", hits: [] }); return; }
    let live = true;
    const id = setTimeout(async () => {
      const r = await searchPc(t).catch(() => null);
      if (live) setPcHits(r && r.ok ? { pc: r.pc, hits: r.hits } : { pc: "", hits: [] });
    }, 450);
    return () => { live = false; clearTimeout(id); };
  }, [q, scope, filesOnly]);
  const openPcHit = async (h: PcHit) => {
    if (h.k !== "f" || !h.p) return;
    setNote(`Getting ${h.n} from your PC…`);
    const pc = await findPc();
    if (!pc) { setNote("Your PC is not reachable."); return; }
    const dest = `${DOWNLOAD_DIR}/${h.n.replace(/[\\/:*?"<>|]/g, "_")}`;
    const r = await getFile(pc, h.p, dest);
    if (!r.ok) { setNote(String(r.error ?? "Could not get it.")); return; }
    setNote("");
    openItem(dest, false);
  };

  const files = res?.files?.items ?? [];

  const openHit = (h: SearchHit) => {
    remember(q);
    if (onPick) return onPick(h);
    const item = { path: h.path, name: h.name, dir: false, size: h.size, modified: h.modified };
    if (isNoteFile(h.name) || (/\.zip$/i.test(h.name))) {
      appAlert(h.name, "What would you like to do with this file?", [
        { text: "Import into notes", onPress: () => void runNoteImport([{ uri: fileUriFor(h.path), name: h.name, size: h.size }], (t) => setNote(t ?? "")) },
        { text: "Open with another app", onPress: () => { const r = openItem(h.path, false); if (!r.ok) setNote(r.error ?? "No app on the phone can open that."); } },
        { text: "Cancel", style: "cancel" },
      ]);
      return;
    }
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
    appAlert("Delete?", `“${path.split("/").pop()}” will go to the recycle folder, where it stays for 30 days.`, [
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

  const nothing = res && !files.length && !res.notes.length && !res.tasks.length && !hasQuick;

  return (
    <View style={styles.panel}>
      <ScreenFade />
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
            placeholder={filesOnly ? "Search files" : "Search files, notes, people, apps"}
            placeholderTextColor={LOOK.faint}
            returnKeyType="search"
            onSubmitEditing={() => { remember(q); void run(); }}
            style={styles.input}
          />
          {q ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setQ("")}>
              <MaterialIcons name="close" size={20} color={LOOK.muted} />
            </Pressable>
          ) : null}
        </View>
      </View>
      {filesOnly ? null : <Segments items={SCOPES} value={scope} onPick={setScope} />}
      {scope !== "notes" && scope !== "tasks" ? <Chips items={KINDS} value={kind} onPick={setKind} /> : null}
      <Pressable accessibilityRole="button" onPress={() => setMore(!more)} style={styles.moreBtn}>
        <MaterialIcons name="tune" size={18} color={LOOK.soft} />
        <Text style={styles.moreText}>Filters{activeFilters ? ` (${activeFilters})` : ""}</Text>
        <MaterialIcons name={more ? "expand-less" : "expand-more"} size={18} color={LOOK.soft} />
      </Pressable>
      {more ? (
        <View style={styles.card}>
          {folder ? (
            <>
              <Text style={styles.cardHead}>Where</Text>
              <Chips items={[{ id: "no", label: "Whole phone" }, { id: "yes", label: "This folder" }]} value={inFolder ? "yes" : "no"} onPick={(v) => setInFolder(v === "yes")} />
            </>
          ) : null}
          <Text style={styles.cardHead}>Place</Text>
          <Chips items={PLACES} value={place} onPick={setPlace} />
          <Text style={styles.cardHead}>Look in</Text>
          <Chips items={WHERES} value={where} onPick={setWhere} />
          <Text style={styles.cardHead}>Changed</Text>
          <Chips items={AGES} value={days} onPick={setDays} />
          <Text style={styles.cardHead}>Order</Text>
          <Chips items={SORTS} value={sort} onPick={setSort} />
        </View>
      ) : null}
      {!q.trim() && !filtering ? (
        <View style={{ gap: 12 }}>
          {recent.length ? (
            <View>
              <View style={styles.recentHead}>
                <Text style={styles.group}>Recent searches</Text>
                <Pressable accessibilityRole="button" onPress={() => forget()}>
                  <Text style={styles.moreText}>Clear</Text>
                </Pressable>
              </View>
              {recent.map((r) => (
                <Pressable key={r} accessibilityRole="button" onPress={() => setQ(r)} style={styles.recentRow}>
                  <MaterialIcons name="history" size={20} color={LOOK.quiet} />
                  <Text style={[styles.name, { flex: 1 }]} numberOfLines={1}>{r}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${r}`} hitSlop={12} onPress={() => forget(r)}>
                    <MaterialIcons name="close" size={20} color={LOOK.quiet} />
                  </Pressable>
                </Pressable>
              ))}
            </View>
          ) : null}
          <View style={styles.tip}>
            <Text style={styles.hint}>Tip: use “quotes” for an exact phrase and a minus sign to leave a word out, like invoice -draft.</Text>
          </View>
        </View>
      ) : null}
      {note ? <Text style={styles.hint}>{note}</Text> : null}
      {busy && !res ? <Text style={styles.hint}>Searching…</Text> : null}
      {nothing ? <Text style={styles.empty}>Nothing found.{res?.files ? `\n${coverageLine(res.files)}` : ""}</Text> : null}
      <FlatList
        data={files}
        keyExtractor={(h) => h.path}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ gap: 8 }}>
            {hasQuick ? (
              <View style={{ gap: 8 }}>
                <Text style={styles.group}>On this phone</Text>
                {quick.apps.map((a) => (
                  <Pressable key={a.pkg} accessibilityRole="button" onPress={() => { remember(q); if (!launchApp(a.pkg)) setNote("That app could not be opened."); }} style={styles.row}>
                    <MaterialIcons name="apps" size={24} color={LOOK.accent} />
                    <Text style={[styles.name, { flex: 1 }]} numberOfLines={1}>Open {a.label}</Text>
                  </Pressable>
                ))}
                {quick.people.map((p) => (
                  <Pressable key={`${p.name}${p.number}`} accessibilityRole="button" onPress={() => { remember(q); void openDialer(p.number); }} style={styles.row}>
                    <MaterialIcons name="call" size={24} color={LOOK.accent} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.name} numberOfLines={1}>{p.name}</Text>
                      <Text style={styles.meta} numberOfLines={1}>{p.number} · opens the dialer</Text>
                    </View>
                  </Pressable>
                ))}
                {quick.settings.map((st) => (
                  <Pressable key={st.screen} accessibilityRole="button" onPress={() => { remember(q); if (!nativeBool("openScreen", st.screen)) setNote("That settings page could not be opened."); }} style={styles.row}>
                    <MaterialIcons name="settings" size={24} color={LOOK.accent} />
                    <Text style={[styles.name, { flex: 1 }]} numberOfLines={1}>{st.label} settings</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          {pcHits.hits.length ? (
            <View style={{ gap: 8 }}>
              <Text style={styles.group}>On your PC ({pcHits.pc})</Text>
              {pcHits.hits.slice(0, 12).map((h, i) => (
                <Pressable key={`${h.k}${h.p ?? h.n}${i}`} accessibilityRole="button" onPress={() => void openPcHit(h)} style={styles.row}>
                  <MaterialIcons name={h.k === "d" ? "folder" : h.k === "n" ? "sticky-note-2" : "insert-drive-file"} size={24} color={LOOK.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name} numberOfLines={1}>{h.n}</Text>
                    <Text style={styles.meta} numberOfLines={1}>{h.k === "n" ? `${h.from ? `Note from ${h.from} · ` : "Note · "}${h.sn ?? ""}` : h.k === "d" ? (h.p ?? "") : `${formatBytes(h.s ?? 0)} · tap to get it`}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          ) : null}
          {res && (res.notes.length || res.tasks.length) ? (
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
          ) : null}
          </View>
        }
        renderItem={({ item: h }) => (
          <Pressable accessibilityRole="button" onPress={() => openHit(h)} onLongPress={() => setDetails(h.path)} style={styles.row}>
            <FileIcon kind={kindOf({ path: h.path, name: h.name, dir: false, size: h.size, modified: h.modified })} size={34} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name} numberOfLines={1}>{h.name}</Text>
              {h.snippet ? <Text style={styles.snippet} numberOfLines={2}>…{h.snippet}…</Text> : null}
              <Text style={styles.meta} numberOfLines={1}>{h.path.includes("/") ? h.path.slice(0, h.path.lastIndexOf("/")) : "Phone"} · {formatBytes(h.size)}{h.modified ? ` · ${new Date(h.modified).toLocaleDateString()}` : ""}{h.fuzzy ? " · close spelling" : ""}</Text>
            </View>
            {onSend ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={() => onSend(h)} style={{ alignItems: "center", height: 44, justifyContent: "center", width: 44 }}>
                <MaterialIcons name="send" size={22} color="#A31621" />
              </Pressable>
            ) : null}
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
      {details ? <DetailsSheet path={details} onClose={() => setDetails(null)} /> : null}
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
  panel: { ...SCREEN_PANEL, gap: 8 },
  header: { alignItems: "center", flexDirection: "row", gap: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  box: { alignItems: "center", backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 999, borderWidth: 1, flex: 1, flexDirection: "row", gap: 8, paddingHorizontal: 16 },
  input: { color: LOOK.ink, flex: 1, fontSize: 16, paddingVertical: 12 },
  segs: { backgroundColor: LOOK.chip, borderRadius: 16, flexDirection: "row", padding: 4 },
  seg: { alignItems: "center", borderRadius: 12, flex: 1, paddingVertical: 8 },
  segOn: { backgroundColor: LOOK.accent },
  segText: { color: LOOK.soft, fontSize: 13 },
  segTextOn: { color: LOOK.card, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { backgroundColor: LOOK.chip, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipOn: { backgroundColor: LOOK.accent },
  chipText: { color: LOOK.ink, fontSize: 13 },
  chipTextOn: { color: LOOK.card, fontWeight: "600" },
  moreBtn: { alignItems: "center", alignSelf: "center", borderColor: LOOK.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 4, paddingHorizontal: 16, paddingVertical: 6 },
  moreText: { color: LOOK.soft, fontSize: 13 },
  card: { backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 16, borderWidth: 1, gap: 8, padding: 12 },
  cardHead: { color: LOOK.muted, fontSize: 12, fontWeight: "600" },
  tip: { backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 16, borderWidth: 1, padding: 12 },
  recentHead: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  recentRow: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 12 },
  hint: { color: LOOK.muted, fontSize: 12, lineHeight: 18 },
  empty: { color: LOOK.muted, fontSize: 14, lineHeight: 20, paddingVertical: 12 },
  group: { color: LOOK.accent, fontSize: 13, fontWeight: "700", letterSpacing: 1, paddingTop: 8, textTransform: "uppercase" },
  row: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 8 },
  name: { color: LOOK.ink, fontSize: 15 },
  snippet: { color: LOOK.muted, fontSize: 12, lineHeight: 17 },
  meta: { color: LOOK.faint, fontSize: 11 },
});
