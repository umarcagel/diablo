import { NAV_PAD } from "@/constants/nav";
import { MaterialIcons } from "@expo/vector-icons";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useMemo, useRef, useState } from "react";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { FlatList, Image, Modal, Pressable, StatusBar, StyleSheet, Text, useWindowDimensions, View } from "react-native";

import { absolutePath } from "@/lib/storage-api";
import { kindOf } from "@/shared/files";

export type ViewItem = { path: string; name: string };

const mmss = (s: number): string => {
  const t = Math.max(0, Math.floor(s || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

function uriFor(path: string): string {
  const abs = absolutePath(path);
  return abs ? `file://${abs}` : "";
}

/** A picture you can pinch to zoom, drag around when zoomed, and double-tap to zoom in and out. */
function Picture({ uri, w, h, rot = 0 }: { uri: string; w: number; h: number; rot?: number }) {
  const scale = useSharedValue(1);
  const saved = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const sx = useSharedValue(0);
  const sy = useSharedValue(0);
  const reset = () => {
    "worklet";
    scale.value = withTiming(1);
    saved.value = 1;
    tx.value = withTiming(0);
    ty.value = withTiming(0);
    sx.value = 0;
    sy.value = 0;
  };
  const pinch = Gesture.Pinch()
    .onUpdate((e) => {
      scale.value = Math.min(6, Math.max(0.7, saved.value * e.scale));
    })
    .onEnd(() => {
      if (scale.value < 1) reset();
      else saved.value = scale.value;
    });
  const pan = Gesture.Pan()
    .manualActivation(true)
    .onTouchesMove((_e, mgr) => {
      if (scale.value > 1.02) mgr.activate();
      else mgr.fail();
    })
    .onUpdate((e) => {
      const mx = (w * scale.value - w) / 2;
      const my = (h * scale.value - h) / 2;
      tx.value = Math.min(mx, Math.max(-mx, sx.value + e.translationX));
      ty.value = Math.min(my, Math.max(-my, sy.value + e.translationY));
    })
    .onEnd(() => {
      sx.value = tx.value;
      sy.value = ty.value;
    });
  const dbl = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      if (scale.value > 1.02) reset();
      else {
        scale.value = withTiming(2.5);
        saved.value = 2.5;
      }
    });
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }] }));
  if (!uri) return <Text style={styles.msg}>This picture could not be opened.</Text>;
  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, dbl)}>
      <Animated.View style={[{ height: h, width: w }, style]}>
        <Image
          source={{ uri }}
          resizeMode="contain"
          style={{ height: rot % 2 ? w : h, width: rot % 2 ? h : w, transform: [{ rotate: `${rot * 90}deg` }] }}
        />
      </Animated.View>
    </GestureDetector>
  );
}

function Clip({ uri, w, h, active }: { uri: string; w: number; h: number; active: boolean }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
  });
  useEffect(() => {
    if (!active) player.pause();
  }, [active, player]);
  return <VideoView player={player} nativeControls contentFit="contain" style={{ height: h, width: w }} />;
}

function Song({ uri, name, active }: { uri: string; name: string; active: boolean }) {
  const player = useAudioPlayer({ uri });
  const st = useAudioPlayerStatus(player);
  const [barW, setBarW] = useState(1);
  useEffect(() => {
    if (!active && st.playing) player.pause();
  }, [active, st.playing, player]);
  const dur = st.duration || 0;
  const ratio = dur ? Math.min(1, (st.currentTime || 0) / dur) : 0;
  return (
    <View style={styles.song}>
      <View style={styles.disc}>
        <MaterialIcons name="music-note" size={64} color="#FFFFFF" />
      </View>
      <Text numberOfLines={2} style={styles.songName}>{name}</Text>
      <Pressable accessibilityRole="adjustable" accessibilityLabel="Seek" onLayout={(e) => setBarW(e.nativeEvent.layout.width || 1)} onPress={(e) => dur && player.seekTo((e.nativeEvent.locationX / barW) * dur)} style={styles.track}>
        <View style={[styles.fill, { width: `${ratio * 100}%` }]} />
      </Pressable>
      <Text style={styles.time}>{mmss(st.currentTime)} / {mmss(dur)}</Text>
      <View style={styles.controls}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back 10 seconds" onPress={() => player.seekTo(Math.max(0, (st.currentTime || 0) - 10))} style={styles.small}>
          <MaterialIcons name="replay-10" size={28} color="#FFFFFF" />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={st.playing ? "Pause" : "Play"} onPress={() => (st.playing ? player.pause() : player.play())} style={styles.big}>
          <MaterialIcons name={st.playing ? "pause" : "play-arrow"} size={40} color="#1F1D1B" />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Forward 10 seconds" onPress={() => player.seekTo(Math.min(dur, (st.currentTime || 0) + 10))} style={styles.small}>
          <MaterialIcons name="forward-10" size={28} color="#FFFFFF" />
        </Pressable>
      </View>
    </View>
  );
}

/** Looks at pictures, plays videos and music inside Diablo. Swipe sideways for the next file of the same kind. */
export function FileViewer({
  items,
  index,
  onClose,
  onShare,
  onSend,
  onOpenOther,
  onDelete,
}: {
  items: ViewItem[];
  index: number;
  onClose: () => void;
  onShare: (path: string) => void;
  onSend?: (path: string) => void;
  onOpenOther: (path: string) => void;
  onDelete: (path: string) => void;
}) {
  const { width } = useWindowDimensions();
  const [area, setArea] = useState(0);
  const height = area;
  const [at, setAt] = useState(index);
  const ref = useRef<FlatList<ViewItem>>(null);
  const cur = items[at];
  const [rots, setRots] = useState<Record<string, number>>({});
  const [show, setShow] = useState(false);
  const isPic = !!cur && kindOf({ name: cur.name, dir: false }) === "image";
  useEffect(() => {
    if (!show) return;
    const t = setTimeout(() => {
      if (at >= items.length - 1) {
        setShow(false);
        return;
      }
      ref.current?.scrollToIndex({ index: at + 1, animated: true });
      setAt(at + 1);
    }, 3500);
    return () => clearTimeout(t);
  }, [show, at, items.length]);
  const uris = useMemo(() => items.map((i) => uriFor(i.path)), [items]);
  return (
    <Modal animationType="slide" statusBarTranslucent onRequestClose={onClose}>
    <GestureHandlerRootView style={{ flex: 1 }}>
    <View style={styles.wrap}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close viewer" onPress={onClose} style={styles.round}>
          <MaterialIcons name="arrow-back" size={22} color="#FFFFFF" />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={styles.title}>{cur?.name}</Text>
          <Text style={styles.count}>{at + 1} of {items.length}</Text>
        </View>
      </View>
      <View style={styles.area} onLayout={(e) => setArea(Math.floor(e.nativeEvent.layout.height))}>
      {area > 0 ? <FlatList
        ref={ref}
        data={items}
        horizontal
        pagingEnabled
        initialScrollIndex={index}
        getItemLayout={(_, i) => ({ index: i, length: width, offset: width * i })}
        keyExtractor={(i) => i.path}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setAt(Math.round(e.nativeEvent.contentOffset.x / width))}
        onScrollBeginDrag={() => setShow(false)}
        windowSize={5}
        renderItem={({ item, index: i }) => {
          const k = kindOf({ name: item.name, dir: false });
          const near = Math.abs(i - at) <= 1;
          return (
            <View style={{ alignItems: "center", height, justifyContent: "center", width }}>
              {!near ? null : k === "image" ? (
                <Picture uri={uris[i]} w={width} h={height} rot={rots[item.path] ?? 0} />
              ) : k === "video" ? (
                i === at ? <Clip uri={uris[i]} w={width} h={height} active /> : null
              ) : (
                <Song uri={uris[i]} name={item.name} active={i === at} />
              )}
            </View>
          );
        }}
      /> : null}
      </View>
      <View style={styles.bottom}>
        {isPic ? (
          <Pressable accessibilityRole="button" onPress={() => cur && setRots((r) => ({ ...r, [cur.path]: ((r[cur.path] ?? 0) + 1) % 4 }))} style={styles.act}>
            <MaterialIcons name="rotate-right" size={22} color="#FFFFFF" />
            <Text style={styles.actText}>Rotate</Text>
          </Pressable>
        ) : null}
        {isPic && items.length > 1 ? (
          <Pressable accessibilityRole="button" onPress={() => setShow((v) => !v)} style={styles.act}>
            <MaterialIcons name={show ? "pause" : "slideshow"} size={22} color="#FFFFFF" />
            <Text style={styles.actText}>{show ? "Stop" : "Slideshow"}</Text>
          </Pressable>
        ) : null}
        {onSend ? (
          <Pressable accessibilityRole="button" onPress={() => cur && onSend(cur.path)} style={styles.act}>
            <MaterialIcons name="send" size={22} color="#FFFFFF" />
            <Text style={styles.actText}>Send</Text>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" onPress={() => cur && onShare(cur.path)} style={styles.act}>
          <MaterialIcons name="share" size={22} color="#FFFFFF" />
          <Text style={styles.actText}>Share</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => cur && onOpenOther(cur.path)} style={styles.act}>
          <MaterialIcons name="open-in-new" size={22} color="#FFFFFF" />
          <Text style={styles.actText}>Other app</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => cur && onDelete(cur.path)} style={styles.act}>
          <MaterialIcons name="delete-outline" size={22} color="#FFFFFF" />
          <Text style={styles.actText}>Delete</Text>
        </Pressable>
      </View>
    </View>
    </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: "#1F1D1B", flex: 1, overflow: "hidden" },
  top: { alignItems: "center", backgroundColor: "#1F1D1B", flexDirection: "row", gap: 12, padding: 14, paddingTop: 14 + (StatusBar.currentHeight ?? 24) },
  area: { flex: 1 },
  round: { alignItems: "center", backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  title: { color: "#FFFFFF", fontSize: 15, fontWeight: "600" },
  count: { color: "#A19D96", fontSize: 12 },
  bottom: { backgroundColor: "#1F1D1B", flexDirection: "row", justifyContent: "space-around", paddingBottom: 12 + NAV_PAD, paddingHorizontal: 8, paddingTop: 12 },
  act: { alignItems: "center", flex: 1, gap: 4, paddingVertical: 4 },
  actText: { color: "#FFFFFF", fontSize: 12 },
  msg: { color: "#A19D96", fontSize: 14, paddingHorizontal: 28, textAlign: "center" },
  song: { alignItems: "center", gap: 16, paddingHorizontal: 28, width: "100%" },
  disc: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, height: 150, justifyContent: "center", width: 150 },
  songName: { color: "#FFFFFF", fontFamily: "serif", fontSize: 20, textAlign: "center" },
  track: { backgroundColor: "rgba(255,255,255,0.2)", borderRadius: 999, height: 12, overflow: "hidden", width: "100%" },
  fill: { backgroundColor: "#FFFFFF", height: 12 },
  time: { color: "#A19D96", fontSize: 12 },
  controls: { alignItems: "center", flexDirection: "row", gap: 24 },
  small: { alignItems: "center", height: 48, justifyContent: "center", width: 48 },
  big: { alignItems: "center", backgroundColor: "#FFFFFF", borderRadius: 999, height: 68, justifyContent: "center", width: 68 },
});
