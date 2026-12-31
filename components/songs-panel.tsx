import { NAV_PAD } from "@/constants/nav";
import { LOOK } from "@/constants/look";
import { MaterialIcons } from "@expo/vector-icons";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StatusBar, StyleSheet, Text, TextInput, View } from "react-native";

import { loadAudioFolders, loadHidden, loadSongs, saveHidden, type SongSort } from "@/lib/music-library";
import { closeSongs, playQueue, useMusic } from "@/lib/music";
import type { FileItem } from "@/shared/files";
import { folderRows, isHidden, setDirHidden, toggleWhatsApp, whatsappHidden } from "@/shared/music-hide";
import { currentTrack, songTitle } from "@/shared/music-queue";

const ROW = 64;
const SORTS: { key: SongSort; label: string }[] = [
  { key: "new", label: "Newest saved" },
  { key: "old", label: "Oldest saved" },
  { key: "name", label: "A to Z" },
];
const folderOf = (path: string): string => { const p = path.split("/"); return p.length > 1 ? p[p.length - 2] : ""; };
const dateText = (ms: number): string => (ms > 0 ? new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

const SongRow = memo(function SongRow({ item, index, now, onPlay }: { item: FileItem; index: number; now: boolean; onPlay: (i: number) => void }) {
  return (
    <Pressable android_disableSound accessibilityRole="button" onPress={() => onPlay(index)} style={s.row}>
      <MaterialIcons name={now ? "equalizer" : "music-note"} size={22} color={now ? LOOK.accent : LOOK.faint} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={[s.rowText, now && { color: LOOK.accent }]}>{songTitle(item.name)}</Text>
        <Text numberOfLines={1} style={s.rowSub}>{folderOf(item.path)}{item.modified ? `  ·  ${dateText(item.modified)}` : ""}</Text>
      </View>
    </Pressable>
  );
});

/** Every song on the phone outside the folders you hid: newest saved first (or oldest, or A to Z), with search. Back goes one step. */
export function SongsHost() {
  const m = useMusic();
  const show = m.songs;
  const [sort, setSort] = useState<SongSort>("new");
  const [rules, setRules] = useState<string[] | null>(null);
  const [songs, setSongs] = useState<FileItem[]>([]);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [find, setFind] = useState<string | null>(null);
  const [folders, setFolders] = useState(false);
  useEffect(() => { if (show) void loadHidden().then(setRules); else { setFind(null); setFolders(false); } }, [show]);
  useEffect(() => {
    if (!show || !rules) return;
    let live = true;
    setLoading(true);
    void loadSongs(sort, rules, (part) => live && setSongs(part)).then((r) => {
      if (!live) return;
      setSongs(r.items);
      setHiddenCount(Math.max(0, r.all - r.total));
      setLoading(false);
    });
    return () => { live = false; };
  }, [show, rules, sort]);
  const shown = useMemo(() => {
    const q = (find ?? "").trim().toLowerCase();
    return q ? songs.filter((x) => songTitle(x.name).toLowerCase().includes(q)) : songs;
  }, [songs, find]);
  const nowPath = m.queue ? currentTrack(m.queue)?.path : null;
  const play = useCallback((i: number) => playQueue(shown.map((x) => ({ path: x.path, name: x.name })), i), [shown]);
  if (!show) return null;
  const back = () => {
    if (folders) return setFolders(false);
    if (find !== null) return setFind(null);
    closeSongs();
  };
  const next = () => setSort(SORTS[(SORTS.findIndex((x) => x.key === sort) + 1) % SORTS.length].key);
  return (
    <Modal animationType="fade" statusBarTranslucent onRequestClose={back}>
      <View style={s.wrap}>
        <View style={s.top}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back" onPress={back} style={s.round}>
            <MaterialIcons name="arrow-back" size={24} color={LOOK.accent} />
          </Pressable>
          {find !== null && !folders ? (
            <TextInput autoFocus value={find} onChangeText={setFind} placeholder="Find a song" placeholderTextColor={LOOK.faint} style={s.input} />
          ) : (
            <Text numberOfLines={1} style={s.title}>{folders ? "Hide folders" : `Songs (${shown.length.toLocaleString()})`}</Text>
          )}
          {!folders ? (
            <>
              <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Find a song" onPress={() => setFind(find === null ? "" : null)} style={s.round}>
                <MaterialIcons name="search" size={24} color={LOOK.ink} />
              </Pressable>
              <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Hide folders" onPress={() => setFolders(true)} style={s.round}>
                <MaterialIcons name="visibility-off" size={22} color={hiddenCount ? LOOK.accent : LOOK.ink} />
              </Pressable>
            </>
          ) : null}
        </View>
        {folders ? (
          <FoldersList onChange={setRules} />
        ) : (
          <>
            <View style={s.sortRow}>
              <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Change the order" onPress={next} style={s.chip}>
                <MaterialIcons name="swap-vert" size={18} color={LOOK.soft} />
                <Text style={s.chipText}>{SORTS.find((x) => x.key === sort)?.label}</Text>
              </Pressable>
              {hiddenCount ? <Text style={s.hint}>{hiddenCount.toLocaleString()} hidden</Text> : null}
            </View>
            <FlatList
              data={shown}
              keyExtractor={(x: FileItem) => x.path}
              getItemLayout={(_d, i) => ({ length: ROW, offset: ROW * i, index: i })}
              initialNumToRender={14}
              maxToRenderPerBatch={10}
              windowSize={11}
              removeClippedSubviews
              contentContainerStyle={{ paddingBottom: NAV_PAD }}
              ListEmptyComponent={<Text style={s.empty}>{loading ? "" : find ? "No song matches that." : "No songs found."}</Text>}
              renderItem={({ item, index }: { item: FileItem; index: number }) => <SongRow item={item} index={index} now={item.path === nowPath} onPlay={play} />}
            />
          </>
        )}
      </View>
    </Modal>
  );
}

/** The list of folders that hold songs, each with a switch to show or hide it. WhatsApp is one row. Nothing is deleted. */
export function FoldersList({ onChange }: { onChange?: (rules: string[]) => void }) {
  const [rules, setRules] = useState<string[]>([]);
  const [dirs, setDirs] = useState<{ dir: string; count: number }[] | null>(null);
  useEffect(() => { void loadHidden().then(setRules); void loadAudioFolders().then(setDirs); }, []);
  const change = (r: string[]) => { setRules(r); void saveHidden(r); onChange?.(r); };
  const { rows, whatsapp } = useMemo(() => folderRows(dirs ?? [], rules), [dirs, rules]);
  const wa = whatsappHidden(rules);
  return (
    <FlatList
      data={rows}
      keyExtractor={(r) => r.dir || "(root)"}
      contentContainerStyle={{ paddingBottom: NAV_PAD }}
      ListHeaderComponent={
        <View>
          <Text style={s.hint2}>Hidden folders stay on your phone. They just do not show in your music.</Text>
          {whatsapp.count ? (
            <Pressable android_disableSound accessibilityRole="button" onPress={() => change(toggleWhatsApp(rules))} style={s.row}>
              <MaterialIcons name={wa ? "visibility-off" : "visibility"} size={22} color={wa ? LOOK.faint : LOOK.accent} />
              <View style={{ flex: 1 }}>
                <Text style={[s.rowText, wa && { color: LOOK.faint }]}>WhatsApp</Text>
                <Text style={s.rowSub}>{whatsapp.count.toLocaleString()} sounds in {whatsapp.folders} folder{whatsapp.folders === 1 ? "" : "s"}</Text>
              </View>
            </Pressable>
          ) : null}
        </View>
      }
      ListEmptyComponent={<Text style={s.empty}>{dirs === null ? "" : "No other folders with songs."}</Text>}
      renderItem={({ item }) => (
        <Pressable android_disableSound accessibilityRole="button" onPress={() => change(setDirHidden(rules, item.dir, !isHidden(item.dir, rules)))} style={s.row}>
          <MaterialIcons name={item.hidden ? "visibility-off" : "visibility"} size={22} color={item.hidden ? LOOK.faint : LOOK.accent} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={[s.rowText, item.hidden && { color: LOOK.faint }]}>{item.dir || "Phone storage"}</Text>
            <Text style={s.rowSub}>{item.count.toLocaleString()} song{item.count === 1 ? "" : "s"}</Text>
          </View>
        </Pressable>
      )}
    />
  );
}

/** The same Folders list as its own full screen, for the Audio list in Files. */
export function FoldersSheet({ visible, onClose, onChange }: { visible: boolean; onClose: () => void; onChange?: (rules: string[]) => void }) {
  if (!visible) return null;
  return (
    <Modal animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={s.wrap}>
        <View style={s.top}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={s.round}>
            <MaterialIcons name="arrow-back" size={24} color={LOOK.accent} />
          </Pressable>
          <Text numberOfLines={1} style={s.title}>Hide folders</Text>
        </View>
        <FoldersList onChange={onChange} />
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  wrap: { backgroundColor: LOOK.bg, flex: 1, paddingHorizontal: 16, paddingTop: (StatusBar.currentHeight ?? 24) + 8 },
  top: { alignItems: "center", flexDirection: "row", gap: 4, marginBottom: 8 },
  round: { alignItems: "center", height: 44, justifyContent: "center", width: 44 },
  title: { color: LOOK.ink, flex: 1, fontFamily: LOOK.serif, fontSize: 24, paddingLeft: 4 },
  input: { backgroundColor: LOOK.chip, borderRadius: 12, color: LOOK.ink, flex: 1, fontSize: 16, paddingHorizontal: 16, paddingVertical: 8 },
  sortRow: { alignItems: "center", flexDirection: "row", gap: 12, marginBottom: 8 },
  chip: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, flexDirection: "row", gap: 4, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { color: LOOK.soft, fontSize: 14 },
  hint: { color: LOOK.muted, fontSize: 13 },
  hint2: { color: LOOK.muted, fontSize: 14, paddingBottom: 12 },
  row: { alignItems: "center", borderBottomColor: LOOK.line, borderBottomWidth: 1, flexDirection: "row", gap: 12, height: ROW },
  rowText: { color: LOOK.ink, fontSize: 16 },
  rowSub: { color: LOOK.muted, fontSize: 13, marginTop: 2 },
  empty: { color: LOOK.muted, fontSize: 15, paddingVertical: 24, textAlign: "center" },
});
