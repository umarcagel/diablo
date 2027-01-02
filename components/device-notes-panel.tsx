import { calm, touched } from "@/lib/calm";
import { makeJumpWatch } from "@/lib/jump-log";
import { deviceNoteHeight } from "@/shared/row-height";
import { MaterialIcons } from "@expo/vector-icons";
import { SCREEN_PANEL } from "@/constants/screen";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, BackHandler, FlatList, PixelRatio, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from "react-native";

import { SavedTabs } from "@/components/saved-tabs";
import { Sheet, SheetGroup, SheetRow } from "@/components/sheet";
import { canReadDeviceNotes, deviceNotesScanOn, importAsNote, loadDeviceNotes, loadTopicOverrides, makeTidyCopy, moveToTopic, readDeviceNote, refreshIndex, setDeviceNotesScan, suggestFromFile } from "@/lib/devnotes";
import { openAccessSettings, openItem } from "@/lib/files-api";
import { kv } from "@/lib/storage";
import { applyOverrides, excerptOf, findDuplicates, searchDeviceNotes, SOURCE_NAMES, sourceCounts, TIDY_MODES, tidyPlan, TOPIC_NAMES, TOPIC_ORDER, topicCounts, type Classified, type SourceId, type TidyMode, type TopicId } from "@/shared/devnotes";
import { formatBytes } from "@/shared/phone-format";

const day = (ms: number) => (ms ? new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");

export function DeviceNotesPanel({ onClose, onOpenNotes, onOpenInbox, onSwitch }: { onClose: () => void; onOpenNotes?: () => void; onOpenInbox?: () => void; onSwitch?: () => void }) {
  const jumpWatch = useRef(makeJumpWatch("Phone notes"));
  const { height } = useWindowDimensions();
  const [access, setAccess] = useState(canReadDeviceNotes());
  const [rawNotes, setNotes] = useState<Classified[]>([]);
  const [overrides, setOverrides] = useState<Record<string, TopicId>>({});
  const [source, setSource] = useState<SourceId | "all">("all");
  const [dupOnly, setDupOnly] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [total, setTotal] = useState(0);
  const [read, setRead] = useState(0);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<TopicId | "all">("all");
  const [open, setOpen] = useState<Classified | null>(null);
  const [body, setBody] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [scanOn, setScanOn] = useState(true);

  const load = useCallback(() => {
    const r = loadDeviceNotes();
    if (r.ok) {
      setNotes(r.data.notes);
      setTotal(r.data.total);
      setRead(r.data.read);
      setError("");
    } else setError(r.error === "needs_access" ? "" : r.error);
  }, []);

  useEffect(() => {
    if (!access) return;
    load();
    void deviceNotesScanOn(kv).then(setScanOn);
    void loadTopicOverrides(kv).then(setOverrides);
    // While the phone is still reading files in the background, look again every few seconds.
    const t = setInterval(() => { if (calm()) load(); }, 6000);
    return () => clearInterval(t);
  }, [access, load]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") setAccess(canReadDeviceNotes());
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (open) setOpen(null);
      else onClose();
      return true;
    });
    return () => sub.remove();
  }, [open, onClose]);

  const notes = useMemo(() => applyOverrides(rawNotes, overrides), [rawNotes, overrides]);
  const dupGroups = useMemo(() => findDuplicates(notes), [notes]);
  const dupPaths = useMemo(() => new Set(dupGroups.flat().map((n) => n.path)), [dupGroups]);
  const shown = useMemo(() => {
    const found = searchDeviceNotes(notes, query, topic === "all" ? undefined : topic, source === "all" ? undefined : source);
    return dupOnly ? found.filter((n) => dupPaths.has(n.path)) : found;
  }, [notes, query, topic, source, dupOnly, dupPaths]);
  const counts = useMemo(() => topicCounts(notes), [notes]);
  const sources = useMemo(() => sourceCounts(notes), [notes]);

  const show = (n: Classified) => {
    const r = readDeviceNote(n.path);
    setBody(r.ok ? r.text : r.error ?? "That file could not be read.");
    setOpen(n);
    setNote("");
  };

  const tidy = async (mode: TidyMode) => {
    setToolsOpen(false);
    setBusy(true);
    const r = await makeTidyCopy(notes, mode);
    setBusy(false);
    setNote(r.text);
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close notes on this phone" onPress={onClose} style={styles.backdrop} />
      <View style={[styles.panel, { height: Math.round(height * 0.92) }]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={open ? () => setOpen(null) : onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={styles.title}>{open ? open.title : "Notes on this phone"}</Text>
          </View>
        </View>
        {onSwitch && !open ? <SavedTabs current="notes" onSwitch={onSwitch} /> : null}

        {!access ? (
          <View style={styles.card}>
            <Text style={styles.value}>Diablo needs one switch to read your files</Text>
            <Text style={styles.hint}>Android asks you to allow “access to manage all files” for Diablo AI. Everything is read on the phone. Nothing goes to an AI unless you ask a question about it.</Text>
            <Pressable accessibilityRole="button" onPress={openAccessSettings} style={styles.primary}>
              <Text style={styles.primaryText}>Open the switch</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setAccess(canReadDeviceNotes())} style={styles.secondary}>
              <Text style={styles.secondaryText}>I switched it on</Text>
            </Pressable>
          </View>
        ) : open ? (
          <>
            <Text style={styles.hint}>{SOURCE_NAMES[open.source]} · {TOPIC_NAMES[open.topic]}{open.why.length ? ` (because: ${open.why.join(", ")})` : ""} · /{open.path} · {formatBytes(open.size)} · {day(open.modified)}</Text>
            <Pressable accessibilityRole="button" onPress={() => setMoveOpen(true)} style={[styles.chip, { alignSelf: "flex-start", marginTop: 8 }]}>
              <Text style={styles.chipText}>Wrong topic? Move it</Text>
            </Pressable>
            <ScrollView style={styles.body}>
              <Text selectable style={styles.bodyText}>{body}</Text>
            </ScrollView>
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                onPress={async () => {
                  const r = await importAsNote(kv, open);
                  setNote(r.ok ? "Saved a copy in your Diablo notes." : r.error ?? "That did not work.");
                }}
                style={styles.primarySmall}
              >
                <Text style={styles.primaryText}>Save as a Diablo note</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={async () => {
                  const r = await suggestFromFile(kv, open);
                  setNote(r.error ? r.error : r.found ? `Found ${r.found} possible task${r.found === 1 ? "" : "s"}. Check Tasks & inbox.` : "No dates to act on were found.");
                }}
                style={styles.chip}
              >
                <Text style={styles.chipText}>Find tasks in it</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => { const r = openItem(open.path, false); if (!r.ok) setNote(r.error ?? "No app can open it."); }} style={styles.chip}>
                <Text style={styles.chipText}>Other app</Text>
              </Pressable>
              {onOpenNotes ? (
                <Pressable accessibilityRole="button" onPress={onOpenNotes} style={styles.chip}>
                  <Text style={styles.chipText}>Diablo notes</Text>
                </Pressable>
              ) : null}
              {onOpenInbox ? (
                <Pressable accessibilityRole="button" onPress={onOpenInbox} style={styles.chip}>
                  <Text style={styles.chipText}>Tasks & inbox</Text>
                </Pressable>
              ) : null}
            </View>
          </>
        ) : (
          <>
            <Text numberOfLines={1} style={styles.hint}>
              {total ? `${total} files${read < total ? ` · reading ${read}/${total}` : ""}` : "Looking for notes…"}
            </Text>
            <View style={styles.search}>
              <MaterialIcons name="search" size={20} color="#77736D" />
              <TextInput value={query} onChangeText={setQuery} placeholder="Search inside notes" placeholderTextColor="#A19D96" style={styles.searchInput} />
              <Pressable accessibilityRole="button" accessibilityLabel="Look again" hitSlop={8} onPress={() => { refreshIndex(); load(); }}>
                <MaterialIcons name="refresh" size={22} color="#77736D" />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Filters" hitSlop={8} onPress={() => setFilterOpen(true)}>
                <MaterialIcons name="tune" size={22} color={topic !== "all" || source !== "all" ? "#A31621" : "#77736D"} />
              </Pressable>
            </View>
            {topic !== "all" || source !== "all" ? (
              <View style={styles.active}>
                {topic !== "all" ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Remove filter ${TOPIC_NAMES[topic]}`} onPress={() => setTopic("all")} style={[styles.chip, styles.chipOn]}>
                    <Text style={styles.chipTextOn}>{TOPIC_NAMES[topic]}  ✕</Text>
                  </Pressable>
                ) : null}
                {source !== "all" ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Remove filter ${SOURCE_NAMES[source]}`} onPress={() => setSource("all")} style={[styles.chip, styles.chipOff]}>
                    <Text style={styles.chipTextOn}>{SOURCE_NAMES[source]}  ✕</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <View style={{ height: 8 }} />
            )}
            {dupOnly ? (
              <Pressable accessibilityRole="button" onPress={() => setDupOnly(false)} style={[styles.chip, { alignSelf: "flex-start", marginBottom: 8 }]}>
                <Text style={styles.chipText}>Showing {dupPaths.size} files with copies · tap to show all</Text>
              </Pressable>
            ) : null}
            {error ? <Text style={[styles.hint, { color: "#A31621" }]}>{error}</Text> : null}
            <FlatList
              data={shown}
              keyExtractor={(n) => n.path}
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingBottom: 90 }}
              getItemLayout={(_d, i) => { const len = deviceNoteHeight(PixelRatio.getFontScale()); return { length: len, offset: len * i, index: i }; }}
              onScroll={(e) => { touched(); jumpWatch.current(e as never, shown.length); }}
              scrollEventThrottle={64}
              initialNumToRender={15}
              windowSize={9}
              ListEmptyComponent={<Text style={[styles.hint, { marginTop: 24, textAlign: "center" }]}>{total && read < total ? "Still reading your files. Check back in a moment." : "No notes found."}</Text>}
              renderItem={({ item: n }) => (
                <Pressable accessibilityRole="button" onPress={() => show(n)} style={[styles.row, { height: deviceNoteHeight(PixelRatio.getFontScale()), overflow: "hidden" }]}>
                  <MaterialIcons name="description" size={24} color="#A31621" />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={styles.value}>{n.title}</Text>
                    <Text numberOfLines={2} style={styles.hint}>{n.text ? excerptOf(n.text, 120) : "Not read yet"}</Text>
                    <Text numberOfLines={1} style={styles.tiny}>{SOURCE_NAMES[n.source]} · {TOPIC_NAMES[n.topic]} · {day(n.modified)}</Text>
                  </View>
                </Pressable>
              )}
            />
            <Pressable accessibilityRole="button" accessibilityLabel="Tidy and clean up" disabled={busy || !notes.length} onPress={() => setToolsOpen(true)} style={[styles.fab, (busy || !notes.length) && { opacity: 0.5 }]}>
              <MaterialIcons name={busy ? "hourglass-empty" : "auto-fix-high"} size={24} color="#FFFFFF" />
            </Pressable>
          </>
        )}
        <Sheet visible={filterOpen} title="Filters" onClose={() => setFilterOpen(false)} maxHeight="80%">
          <SheetGroup title="Topic">
            <SheetRow label="All" hint={`${notes.length} files`} selected={topic === "all"} onPress={() => (setTopic("all"), setFilterOpen(false))} />
            {counts.map((c) => (
              <SheetRow key={c.topic} label={c.label} hint={`${c.count} files`} selected={topic === c.topic} onPress={() => (setTopic(c.topic), setFilterOpen(false))} />
            ))}
          </SheetGroup>
          {sources.length > 1 ? (
            <SheetGroup title="Where it came from">
              <SheetRow label="Any source" selected={source === "all"} onPress={() => (setSource("all"), setFilterOpen(false))} />
              {sources.map((c) => (
                <SheetRow key={c.source} label={c.label} hint={`${c.count} files`} selected={source === c.source} onPress={() => (setSource(c.source), setFilterOpen(false))} />
              ))}
            </SheetGroup>
          ) : null}
        </Sheet>

        <Sheet visible={toolsOpen} title="Tidy and clean up" onClose={() => setToolsOpen(false)}>
          <SheetGroup title="Make a tidy copy">
            {TIDY_MODES.map((m) => {
              const plan = tidyPlan(notes, m.id);
              return <SheetRow key={m.id} icon="folder-copy" label={m.label} hint={`${m.hint} · ${plan.length} folders, ${plan.reduce((a, g) => a + g.paths.length, 0)} files`} onPress={() => void tidy(m.id)} />;
            })}
          </SheetGroup>
          <SheetGroup title="Clean up">
            <SheetRow
              icon="content-copy"
              label="Find files received twice"
              hint={dupGroups.length ? `${dupGroups.length} sets of the same document, ${dupPaths.size} files in all` : "No duplicates found"}
              disabled={!dupGroups.length}
              onPress={() => {
                setToolsOpen(false);
                setTopic("all");
                setSource("all");
                setDupOnly(true);
              }}
            />
          </SheetGroup>
          <SheetGroup title="Reminders">
            <SheetRow
              icon="event-note"
              label="Look for dates and tasks"
              hint="In new files. Chats and anything with passwords are skipped, and you always say yes first."
              right={<Switch value={scanOn} onValueChange={(v) => { setScanOn(v); void setDeviceNotesScan(kv, v); }} />}
            />
          </SheetGroup>
          <Text style={styles.hint}>Copies go to Documents, Diablo Notes by topic. Your original files are never moved, changed or deleted.</Text>
        </Sheet>

        <Sheet visible={moveOpen} title="Move to topic" onClose={() => setMoveOpen(false)}>
          <SheetGroup>
            {TOPIC_ORDER.map((t) => (
              <SheetRow
                key={t}
                label={TOPIC_NAMES[t]}
                selected={open?.topic === t}
                onPress={async () => {
                  if (!open) return;
                  await moveToTopic(kv, open.path, t);
                  setOverrides((o) => ({ ...o, [open.path]: t }));
                  setOpen({ ...open, topic: t, why: ["you moved it here"] });
                  setMoveOpen(false);
                }}
              />
            ))}
          </SheetGroup>
        </Sheet>

        {note ? (
          <Pressable onPress={() => setNote("")} style={styles.note}>
            <Text style={styles.noteText}>{note}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.28)" },
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  eyebrow: { color: "#77736D", fontSize: 11, fontWeight: "600", letterSpacing: 1 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 22 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  value: { color: "#1F1D1B", fontSize: 15 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18 },
  tiny: { color: "#A19D96", fontSize: 11, marginTop: 2 },
  card: { backgroundColor: "#F9F8F5", borderRadius: 16, gap: 8, marginTop: 8, padding: 14 },
  primary: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, marginTop: 6, paddingVertical: 12 },
  primarySmall: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10 },
  primaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  secondary: { alignItems: "center", borderColor: "#E7E4DE", borderRadius: 999, borderWidth: 1, paddingVertical: 12 },
  secondaryText: { color: "#1F1D1B", fontSize: 14, fontWeight: "600" },
  search: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, flexDirection: "row", gap: 12, marginTop: 8, paddingHorizontal: 12 },
  searchInput: { color: "#1F1D1B", flex: 1, fontSize: 14, paddingVertical: 8 },
  topics: { flexGrow: 0, marginVertical: 8 },
  chip: { backgroundColor: "#F9F8F5", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipOn: { backgroundColor: "#A31621" },
  chipOff: { backgroundColor: "#1F1D1B" },
  chipText: { color: "#1F1D1B", fontSize: 12, fontWeight: "600" },
  chipTextOn: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  row: { alignItems: "flex-start", flexDirection: "row", gap: 12, paddingHorizontal: 4, paddingVertical: 10 },
  body: { backgroundColor: "#F9F8F5", borderRadius: 16, flex: 1, marginTop: 8, padding: 14 },
  bodyText: { color: "#1F1D1B", fontSize: 14, lineHeight: 21 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  active: { flexDirection: "row", gap: 8, marginVertical: 8 },
  fab: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, bottom: 16, elevation: 6, height: 52, justifyContent: "center", position: "absolute", right: 4, width: 52 },
  note: { backgroundColor: "#1F1D1B", borderRadius: 16, marginTop: 6, padding: 10 },
  noteText: { color: "#FFFFFF", fontSize: 13 },
});
