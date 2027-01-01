import { calm } from "@/lib/calm";
import { NAV_PAD } from "@/constants/nav";
import { LOOK } from "@/constants/look";
import { MaterialIcons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Modal, Pressable, StatusBar, StyleSheet, Text, View } from "react-native";

import { closeFull, cycleRepeat, nextSong, openFull, openLists, openSongs, pickPlaylist, prevSong, seekRatio, setSleep, stopMusic, toggle, toggleShuffle, useMusic } from "@/lib/music";
import { appAlert } from "@/lib/app-alert";
import { kindOf } from "@/shared/files";
import { clock } from "@/shared/viewer-logic";
import { currentTrack, positionText, songTitle } from "@/shared/music-queue";

const folderOf = (path: string): string => {
  const parts = path.split("/");
  return parts.length > 1 ? parts[parts.length - 2] : "";
};

/** The full music player: a disc, the song, a seek bar and the five buttons. Back goes one step (the music keeps playing). */
export function MusicHost() {
  const m = useMusic();
  const [barW, setBarW] = useState(1);
  const [scrub, setScrub] = useState<number | null>(null);
  const q = m.queue;
  const t = q ? currentTrack(q) : null;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!m.sleepAt) return;
    const id = setInterval(() => { if (calm()) tick((n) => n + 1); }, 15_000);
    return () => clearInterval(id);
  }, [m.sleepAt]);
  if (!m.open || !q || !t) return null;
  const ratio = scrub ?? (m.dur ? Math.min(1, m.cur / m.dur) : 0);
  const at = (x: number) => Math.max(0, Math.min(1, x / barW));
  return (
    <Modal animationType="fade" statusBarTranslucent onRequestClose={closeFull}>
      <View style={s.wrap}>
        <View style={s.top}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back" onPress={closeFull} style={s.round}>
            <MaterialIcons name="arrow-back" size={24} color={LOOK.accent} />
          </Pressable>
          <Text style={s.pos}>{positionText(q)}</Text>
          <View style={s.topRight}>
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Add this song to a playlist" onPress={() => pickPlaylist([t])} style={s.round}>
              <MaterialIcons name="playlist-add" size={26} color={LOOK.ink} />
            </Pressable>
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="All songs" onPress={openSongs} style={s.round}>
              <MaterialIcons name="library-music" size={26} color={LOOK.ink} />
            </Pressable>
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Your playlists" onPress={openLists} style={s.round}>
              <MaterialIcons name="queue-music" size={26} color={LOOK.ink} />
            </Pressable>
          </View>
        </View>
        <View style={s.mid}>
          <View style={s.disc}>
            <MaterialIcons name={kindOf({ name: t.name, dir: false }) === "video" ? "movie" : "music-note"} size={96} color="#FFFFFF" />
          </View>
          <Text numberOfLines={2} style={s.title}>{songTitle(t.name)}</Text>
          <Text numberOfLines={1} style={s.sub}>{folderOf(t.path)}</Text>
        </View>
        <View style={s.bottom}>
          <View
            onLayout={(e) => setBarW(e.nativeEvent.layout.width || 1)}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderGrant={(e) => setScrub(at(e.nativeEvent.locationX))}
            onResponderMove={(e) => setScrub(at(e.nativeEvent.locationX))}
            onResponderRelease={(e) => { seekRatio(at(e.nativeEvent.locationX)); setScrub(null); }}
            style={s.seekHit}
          >
            <View pointerEvents="none" style={s.track}>
              <View style={[s.fill, { width: `${ratio * 100}%` }]} />
            </View>
          </View>
          <View style={s.times}>
            <Text style={s.time}>{clock(scrub != null ? scrub * m.dur : m.cur)}</Text>
            <Text style={s.time}>{clock(m.dur)}</Text>
          </View>
          <View style={s.sleepRow}>
            <Pressable
              android_disableSound
              accessibilityRole="button"
              accessibilityLabel="Sleep timer"
              onPress={() =>
                appAlert("Sleep timer", "Pause the music after:", [
                  { text: "10 minutes", onPress: () => setSleep(10) },
                  { text: "20 minutes", onPress: () => setSleep(20) },
                  { text: "30 minutes", onPress: () => setSleep(30) },
                  { text: "60 minutes", onPress: () => setSleep(60) },
                  ...(m.sleepAt ? [{ text: "Timer off", onPress: () => setSleep(null) }] : []),
                  { text: "Cancel", style: "cancel" as const },
                ])
              }
              style={[s.sleep, m.sleepAt ? { backgroundColor: LOOK.chip } : null]}
            >
              <MaterialIcons name="bedtime" size={20} color={m.sleepAt ? LOOK.accent : LOOK.faint} />
              {m.sleepAt ? <Text style={s.sleepText}>{Math.max(1, Math.ceil((m.sleepAt - Date.now()) / 60000))} min</Text> : null}
            </Pressable>
          </View>
          <View style={s.controls}>
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={q.shuffle ? "Shuffle on" : "Shuffle off"} onPress={toggleShuffle} style={s.small}>
              <MaterialIcons name="shuffle" size={24} color={q.shuffle ? LOOK.accent : LOOK.faint} />
            </Pressable>
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Previous song" onPress={prevSong} style={s.skip}>
              <MaterialIcons name="skip-previous" size={36} color={LOOK.ink} />
            </Pressable>
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={m.playing ? "Pause" : "Play"} onPress={toggle} style={s.big}>
              <MaterialIcons name={m.playing ? "pause" : "play-arrow"} size={44} color="#FFFFFF" />
            </Pressable>
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Next song" onPress={nextSong} style={s.skip}>
              <MaterialIcons name="skip-next" size={36} color={LOOK.ink} />
            </Pressable>
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={q.repeat === "off" ? "Repeat off" : q.repeat === "one" ? "Repeat this song" : "Repeat all"} onPress={cycleRepeat} style={s.small}>
              <MaterialIcons name={q.repeat === "one" ? "repeat-one" : "repeat"} size={24} color={q.repeat === "off" ? LOOK.faint : LOOK.accent} />
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** A thin strip at the bottom of Files while music is on: the song, play or pause, and close. Tap it to open the player. */
export function MusicBar() {
  const m = useMusic();
  const t = m.queue ? currentTrack(m.queue) : null;
  if (!m.queue || !t) return null;
  return (
    <View style={s.bar}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Open the music player" onPress={openFull} style={s.barMain}>
        <View style={s.barDisc}>
          <MaterialIcons name="music-note" size={20} color="#FFFFFF" />
        </View>
        <Text numberOfLines={1} style={s.barTitle}>{songTitle(t.name)}</Text>
      </Pressable>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={m.playing ? "Pause" : "Play"} onPress={toggle} style={s.barBtn}>
        <MaterialIcons name={m.playing ? "pause" : "play-arrow"} size={26} color={LOOK.ink} />
      </Pressable>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Stop the music" onPress={stopMusic} style={s.barBtn}>
        <MaterialIcons name="close" size={22} color={LOOK.muted} />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { backgroundColor: LOOK.bg, flex: 1, paddingBottom: NAV_PAD, paddingHorizontal: 24, paddingTop: (StatusBar.currentHeight ?? 24) + 8 },
  top: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  round: { alignItems: "center", height: 42, justifyContent: "center", width: 42 },
  topRight: { flexDirection: "row" },
  sleepRow: { alignItems: "center", marginTop: 8 },
  sleep: { alignItems: "center", borderRadius: 999, flexDirection: "row", gap: 4, height: 40, justifyContent: "center", paddingHorizontal: 12 },
  sleepText: { color: LOOK.accent, fontSize: 13 },
  pos: { color: LOOK.muted, fontSize: 13 },
  mid: { alignItems: "center", flex: 1, gap: 12, justifyContent: "center" },
  disc: { alignItems: "center", backgroundColor: LOOK.accent, borderRadius: 999, height: 220, justifyContent: "center", width: 220 },
  title: { color: LOOK.ink, fontFamily: LOOK.serif, fontSize: 24, marginTop: 16, textAlign: "center" },
  sub: { color: LOOK.muted, fontSize: 14 },
  bottom: { gap: 4, paddingBottom: 16 },
  seekHit: { justifyContent: "center", paddingVertical: 12 },
  track: { backgroundColor: LOOK.line, borderRadius: 999, height: 6, overflow: "hidden", width: "100%" },
  fill: { backgroundColor: LOOK.accent, height: 6 },
  times: { flexDirection: "row", justifyContent: "space-between" },
  time: { color: LOOK.muted, fontSize: 12 },
  controls: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginTop: 12 },
  small: { alignItems: "center", height: 48, justifyContent: "center", width: 48 },
  skip: { alignItems: "center", height: 56, justifyContent: "center", width: 56 },
  big: { alignItems: "center", backgroundColor: LOOK.accent, borderRadius: 999, height: 72, justifyContent: "center", width: 72 },
  bar: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 16, flexDirection: "row", marginTop: 8, paddingHorizontal: 8, paddingVertical: 4 },
  barMain: { alignItems: "center", flex: 1, flexDirection: "row", gap: 12, paddingVertical: 4 },
  barDisc: { alignItems: "center", backgroundColor: LOOK.accent, borderRadius: 999, height: 36, justifyContent: "center", width: 36 },
  barTitle: { color: LOOK.ink, flex: 1, fontSize: 14 },
  barBtn: { alignItems: "center", height: 44, justifyContent: "center", width: 44 },
});
