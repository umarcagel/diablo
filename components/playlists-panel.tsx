import { LOOK } from "@/constants/look";
import { NAV_PAD } from "@/constants/nav";
import { MaterialIcons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import { useEffect, useState } from "react";
import { FlatList, Modal, Pressable, StatusBar, StyleSheet, Text, TextInput, View } from "react-native";

import { appAlert } from "@/lib/app-alert";
import { closeLists, donePicking, playQueue, useMusic } from "@/lib/music";
import { loadPlaylists, savePlaylists } from "@/lib/playlists";
import { absolutePath } from "@/lib/storage-api";
import { songTitle, type Track } from "@/shared/music-queue";
import { addTracks, createPlaylist, deletePlaylist, moveTrack, removeTrack, renamePlaylist, type Playlist } from "@/shared/playlists";

/** Playlists: your lists, one list's songs, and the "add to a playlist" chooser. Back goes one step. */
export function PlaylistsHost() {
  const m = useMusic();
  const [lists, setLists] = useState<Playlist[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [naming, setNaming] = useState<{ mode: "new" | "rename"; value: string } | null>(null);
  const [missing, setMissing] = useState<Set<string>>(new Set());
  const show = m.lists;
  const picking = m.picking;
  useEffect(() => {
    if (show) void loadPlaylists().then(setLists);
    else {
      setOpenId(null);
      setNaming(null);
    }
  }, [show]);
  const open = lists.find((l) => l.id === openId) ?? null;
  useEffect(() => {
    if (!open) return;
    let live = true;
    void (async () => {
      const gone = new Set<string>();
      for (const t of open.tracks.slice(0, 300)) {
        const abs = absolutePath(t.path);
        const info = abs ? await FileSystem.getInfoAsync(`file://${abs}`).catch(() => null) : null;
        if (!info || !info.exists) gone.add(t.path);
      }
      if (live) setMissing(gone);
    })();
    return () => {
      live = false;
    };
  }, [open?.id, open?.tracks.length]);
  if (!show) return null;

  const change = (next: Playlist[], what?: string) => {
    setLists(next);
    void savePlaylists(next, what);
  };
  const back = () => {
    if (naming) return setNaming(null);
    if (picking) {
      donePicking();
      return closeLists();
    }
    if (openId) return setOpenId(null);
    closeLists();
  };
  const submitName = () => {
    if (!naming) return;
    if (naming.mode === "rename" && open) {
      change(renamePlaylist(lists, open.id, naming.value), `Renamed a playlist to ${naming.value.trim()}`);
    } else {
      const made = createPlaylist(lists, naming.value, picking ?? []);
      change(made, `Made the playlist ${made[made.length - 1].name}`);
      if (picking) {
        const n = made[made.length - 1];
        donePicking();
        closeLists();
        appAlert("Added", `${n.tracks.length} ${n.tracks.length === 1 ? "song" : "songs"} added to ${n.name}.`);
      }
    }
    setNaming(null);
  };
  const addHere = (l: Playlist) => {
    if (!picking) return;
    const r = addTracks(lists, l.id, picking);
    change(r.lists, `Added ${r.added} to the playlist ${l.name}`);
    donePicking();
    closeLists();
    appAlert(r.added ? "Added" : "Already there", r.added ? `${r.added} ${r.added === 1 ? "song" : "songs"} added to ${l.name}.` : `Those songs are already in ${l.name}.`);
  };
  const play = (l: Playlist, at: number) => {
    const ok = l.tracks.filter((t) => !missing.has(t.path));
    const t = l.tracks[at];
    const idx = ok.findIndex((x) => x.path === t?.path);
    if (!ok.length) return appAlert("Nothing to play", "Those songs are no longer on the phone.");
    closeLists();
    playQueue(ok, Math.max(0, idx));
  };
  const title = naming ? (naming.mode === "new" ? "New playlist" : "Rename") : picking ? "Add to a playlist" : open ? open.name : "Playlists";
  return (
    <Modal animationType="fade" statusBarTranslucent onRequestClose={back}>
      <View style={s.wrap}>
        <View style={s.top}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back" onPress={back} style={s.round}>
            <MaterialIcons name="arrow-back" size={24} color={LOOK.accent} />
          </Pressable>
          <Text numberOfLines={1} style={s.title}>{title}</Text>
          {open && !naming && !picking ? (
            <>
              <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Play all" onPress={() => play(open, 0)} style={s.round}>
                <MaterialIcons name="play-circle-filled" size={28} color={LOOK.accent} />
              </Pressable>
              <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Rename" onPress={() => setNaming({ mode: "rename", value: open.name })} style={s.round}>
                <MaterialIcons name="edit" size={22} color={LOOK.muted} />
              </Pressable>
              <Pressable
                android_disableSound
                accessibilityRole="button"
                accessibilityLabel="Delete this playlist"
                onPress={() =>
                  appAlert(`Delete ${open.name}?`, "The songs stay on your phone. Only this playlist is deleted.", [
                    { text: "Delete", style: "destructive", onPress: () => { change(deletePlaylist(lists, open.id), `Deleted the playlist ${open.name}`); setOpenId(null); } },
                    { text: "Keep it", style: "cancel" },
                  ])
                }
                style={s.round}
              >
                <MaterialIcons name="delete-outline" size={24} color={LOOK.muted} />
              </Pressable>
            </>
          ) : !open && !naming ? (
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="New playlist" onPress={() => setNaming({ mode: "new", value: "" })} style={s.round}>
              <MaterialIcons name="add" size={28} color={LOOK.accent} />
            </Pressable>
          ) : null}
        </View>
        {naming ? (
          <View style={s.nameBox}>
            <TextInput autoFocus value={naming.value} onChangeText={(v) => setNaming({ ...naming, value: v })} onSubmitEditing={submitName} placeholder="Playlist name" placeholderTextColor={LOOK.faint} style={s.input} returnKeyType="done" />
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Save" onPress={submitName} style={s.okBtn}>
              <MaterialIcons name="check" size={24} color="#FFFFFF" />
            </Pressable>
          </View>
        ) : open && !picking ? (
          <FlatList
            data={open.tracks}
            keyExtractor={(t: Track) => t.path}
            contentContainerStyle={{ paddingBottom: NAV_PAD }}
            ListEmptyComponent={<Text style={s.empty}>No songs yet. In Files, hold a song, then tap the playlist button.</Text>}
            renderItem={({ item, index }: { item: Track; index: number }) => (
              <View style={s.row}>
                <Pressable android_disableSound accessibilityRole="button" onPress={() => play(open, index)} style={s.rowMain}>
                  <Text style={s.num}>{index + 1}</Text>
                  <Text numberOfLines={1} style={[s.rowText, missing.has(item.path) ? { color: LOOK.faint } : null]}>{songTitle(item.name)}{missing.has(item.path) ? "  (missing)" : ""}</Text>
                </Pressable>
                <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Move up" onPress={() => change(moveTrack(lists, open.id, index, -1))} style={s.mini}>
                  <MaterialIcons name="keyboard-arrow-up" size={24} color={LOOK.muted} />
                </Pressable>
                <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Move down" onPress={() => change(moveTrack(lists, open.id, index, 1))} style={s.mini}>
                  <MaterialIcons name="keyboard-arrow-down" size={24} color={LOOK.muted} />
                </Pressable>
                <Pressable
                  android_disableSound
                  accessibilityRole="button"
                  accessibilityLabel="Remove from this playlist"
                  onPress={() =>
                    appAlert("Remove from playlist?", `${songTitle(item.name)} stays on your phone.`, [
                      { text: "Remove", style: "destructive", onPress: () => change(removeTrack(lists, open.id, item.path), `Removed a song from the playlist ${open.name}`) },
                      { text: "Keep it", style: "cancel" },
                    ])
                  }
                  style={s.mini}
                >
                  <MaterialIcons name="close" size={20} color={LOOK.muted} />
                </Pressable>
              </View>
            )}
          />
        ) : (
          <FlatList
            data={lists}
            keyExtractor={(l: Playlist) => l.id}
            contentContainerStyle={{ paddingBottom: NAV_PAD }}
            ListHeaderComponent={picking ? <Pressable android_disableSound accessibilityRole="button" onPress={() => setNaming({ mode: "new", value: "" })} style={s.row}><View style={s.rowMain}><MaterialIcons name="add" size={24} color={LOOK.accent} /><Text style={[s.rowText, { color: LOOK.accent }]}>New playlist</Text></View></Pressable> : null}
            ListEmptyComponent={<Text style={s.empty}>{picking ? "" : "No playlists yet. Tap + to make one."}</Text>}
            renderItem={({ item }: { item: Playlist }) => (
              <Pressable android_disableSound accessibilityRole="button" onPress={() => (picking ? addHere(item) : setOpenId(item.id))} style={s.row}>
                <View style={s.rowMain}>
                  <MaterialIcons name="queue-music" size={26} color={LOOK.accent} />
                  <Text numberOfLines={1} style={s.rowText}>{item.name}</Text>
                  <Text style={s.count}>{item.tracks.length}</Text>
                </View>
              </Pressable>
            )}
          />
        )}
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  wrap: { backgroundColor: LOOK.bg, flex: 1, paddingHorizontal: 16, paddingTop: (StatusBar.currentHeight ?? 24) + 8 },
  top: { alignItems: "center", flexDirection: "row", gap: 4, marginBottom: 8 },
  round: { alignItems: "center", height: 44, justifyContent: "center", width: 44 },
  title: { color: LOOK.ink, flex: 1, fontFamily: LOOK.serif, fontSize: 24, paddingLeft: 4 },
  row: { alignItems: "center", borderBottomColor: LOOK.line, borderBottomWidth: 1, flexDirection: "row" },
  rowMain: { alignItems: "center", flex: 1, flexDirection: "row", gap: 12, paddingVertical: 16 },
  rowText: { color: LOOK.ink, flex: 1, fontSize: 16 },
  num: { color: LOOK.faint, fontSize: 13, textAlign: "right", width: 24 },
  count: { color: LOOK.muted, fontSize: 14 },
  mini: { alignItems: "center", height: 44, justifyContent: "center", width: 36 },
  empty: { color: LOOK.muted, fontSize: 15, paddingVertical: 24, textAlign: "center" },
  nameBox: { alignItems: "center", flexDirection: "row", gap: 8, paddingVertical: 8 },
  input: { backgroundColor: LOOK.chip, borderRadius: 12, color: LOOK.ink, flex: 1, fontSize: 16, paddingHorizontal: 16, paddingVertical: 12 },
  okBtn: { alignItems: "center", backgroundColor: LOOK.accent, borderRadius: 999, height: 48, justifyContent: "center", width: 48 },
});
