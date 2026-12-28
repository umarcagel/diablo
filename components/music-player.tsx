import { NAV_PAD } from "@/constants/nav";
import { LOOK } from "@/constants/look";
import { MaterialIcons } from "@expo/vector-icons";
import { useState } from "react";
import { Modal, Pressable, StatusBar, StyleSheet, Text, View } from "react-native";

import { closeFull, cycleRepeat, nextSong, openFull, prevSong, seekRatio, stopMusic, toggle, toggleShuffle, useMusic } from "@/lib/music";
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
          <View style={s.round} />
        </View>
        <View style={s.mid}>
          <View style={s.disc}>
            <MaterialIcons name="music-note" size={96} color="#FFFFFF" />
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
