import { NAV_PAD } from "@/constants/nav";
import { MaterialIcons } from "@expo/vector-icons";
import { Image as ExpoImage } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import { thumbCached, thumbRequest } from "@/lib/files-api";
import { logActivity } from "@/lib/activity";
import { openTook } from "@/lib/smooth";
import type React from "react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { BackHandler, Dimensions, FlatList, Pressable, StatusBar, StyleSheet, Text, View } from "react-native";

import { nativeMedia } from "@/lib/media/native";
import { nativeVoid } from "@/lib/phone-control";
import { absolutePath } from "@/lib/storage-api";
import { pauseMusic, playQueue } from "@/lib/music";
import { loadFit, loadResume, saveFit, savePosition } from "@/lib/viewer-store";
import { contentFitFor, fitLine, modeLabel, nextMode, type FitMode } from "@/shared/video-fit";
import { kindOf } from "@/shared/files";
import { clampSeek, clock, isWide } from "@/shared/viewer-logic";

export type ViewItem = { path: string; name: string };

function uriFor(path: string): string {
  if (/^(file|content):\/\//.test(path)) return path; // opened from another app
  const abs = absolutePath(path);
  return abs ? `file://${abs}` : "";
}

/** A picture you can pinch to zoom, drag around when zoomed, and double-tap to zoom in and out. */
function Picture({ uri, path, w, h, rot = 0, onTap }: { uri: string; path: string; w: number; h: number; rot?: number; onTap: () => void }) {
  // The small picture already made for the grid shows at once while the big one is loaded and sized down for the screen.
  const t0 = useRef(Date.now());
  const [ph, setPh] = useState<string | null>(() => thumbCached(path, undefined, 400) ?? null);
  useEffect(() => {
    if (thumbCached(path, undefined, 400) !== undefined) return;
    const req = thumbRequest(path, undefined, 400);
    let live = true;
    void req.promise.then((u) => live && setPh(u)).catch(() => undefined);
    return () => { live = false; req.cancel(); };
  }, [path]);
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
  const tap = Gesture.Tap().runOnJS(true).onEnd((_e: unknown, ok: boolean) => {
    if (ok) onTap();
  });
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }] }));
  if (!uri) return <Text style={styles.msg}>This picture could not be opened.</Text>;
  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, Gesture.Exclusive(dbl, tap))}>
      <Animated.View style={[{ height: h, width: w }, style]}>
        <ExpoImage
          source={{ uri }}
          placeholder={ph ? { uri: ph } : undefined}
          placeholderContentFit="contain"
          contentFit="contain"
          transition={120}
          onLoad={() => openTook("picture", Date.now() - t0.current)}
          cachePolicy="memory-disk"
          style={{ height: rot % 2 ? w : h, width: rot % 2 ? h : w, transform: [{ rotate: `${rot * 90}deg` }] }}
        />
      </Animated.View>
    </GestureDetector>
  );
}

function Clip({ uri, path, w, h, active, chrome, onTap, onPoke, onTurn, onWide, onPos, onScrub, land, actions, onPrev, onNext }: { uri: string; path: string; w: number; h: number; active: boolean; chrome: boolean; onTap: () => void; onPoke: () => void; onTurn: () => void; onWide: (wide: boolean) => void; onPos: (at: number) => void; onScrub: (on: boolean) => void; land: boolean; actions: React.ReactNode; onPrev?: () => void; onNext?: () => void }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
  });
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [scrub, setScrub] = useState<number | null>(null);
  const [flash, setFlash] = useState("");
  const [barW, setBarW] = useState(1);
  const [mode, setMode] = useState<FitMode>("fit");
  const [vsize, setVsize] = useState<{ w: number; h: number } | null>(null);
  const t0 = useRef(Date.now());
  const [firstFrame, setFirstFrame] = useState(false);
  const [poster, setPoster] = useState<string | null>(() => thumbCached(path, undefined, 400) ?? null);
  useEffect(() => {
    if (thumbCached(path, undefined, 400) !== undefined) return;
    const req = thumbRequest(path, undefined, 400);
    let live = true;
    void req.promise.then((u) => live && setPoster(u)).catch(() => undefined);
    return () => { live = false; req.cancel(); };
  }, [path]);
  useEffect(() => { onScrub(scrub != null); }, [scrub]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void loadFit().then(setMode); }, []);
  const last = useRef({ cur: 0, dur: 0 });
  const sized = useRef(false);
  useEffect(() => {
    if (!active) {
      player.pause();
      return;
    }
    let live = true;
    pauseMusic();
    void loadResume().then((m) => {
      if (!live) return;
      if (m[path]) player.currentTime = m[path];
      player.play();
    });
    const tick = setInterval(() => {
      const c = Number(player.currentTime) || 0;
      const d = Number(player.duration) || 0;
      last.current = { cur: c, dur: d };
      onPos(c);
      setCur(c);
      setDur(d);
      setPlaying(!!player.playing);
      if (!sized.current) {
        const size = (player as unknown as { videoTrack?: { size?: { width: number; height: number } } }).videoTrack?.size;
        if (size && size.width > 0 && size.height > 0) {
          sized.current = true;
          setVsize({ w: size.width, h: size.height });
          onWide(isWide(size.width, size.height));
        }
      }
    }, 250);
    const keep = setInterval(() => {
      if (player.playing) void savePosition(path, last.current.cur, last.current.dur);
    }, 3000);
    return () => {
      live = false;
      clearInterval(tick);
      clearInterval(keep);
      void savePosition(path, last.current.cur, last.current.dur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, player, path]);
  useEffect(() => {
    if (!active || sized.current) return;
    const t = setTimeout(() => {
      if (sized.current) return;
      void nativeMedia()?.videoInfo(uri).then((i) => {
        if (!sized.current && i.width > 0 && i.height > 0) {
          sized.current = true;
          setVsize({ w: i.width, h: i.height });
          onWide(isWide(i.width, i.height));
        }
      }).catch(() => undefined);
    }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, uri]);
  const skip = (delta: number) => {
    const to = clampSeek(Number(player.currentTime) || 0, delta, Number(player.duration) || 0);
    player.currentTime = to;
    setCur(to);
    setFlash(delta < 0 ? "-10 s" : "+10 s");
    setTimeout(() => setFlash(""), 600);
  };
  const tap = Gesture.Tap().runOnJS(true).onEnd((_e: unknown, ok: boolean) => {
    if (ok) onTap();
  });
  const dbl = Gesture.Tap().runOnJS(true).numberOfTaps(2).onEnd((e: { x: number }, ok: boolean) => {
    if (ok) skip(e.x < w / 2 ? -10 : 10);
  });
  const pinch = Gesture.Pinch().runOnJS(true).onEnd((e: { scale: number }) => {
    if (e.scale > 1.12 || e.scale < 0.88) {
      const m: FitMode = e.scale > 1 ? "crop" : "fit";
      setMode(m);
      void saveFit(m);
      setFlash(modeLabel(m));
      setTimeout(() => setFlash(""), 900);
    }
  });
  const cycle = () => {
    onPoke();
    const m = nextMode(mode);
    setMode(m);
    void saveFit(m);
    setFlash(modeLabel(m));
    setTimeout(() => setFlash(""), 900);
  };
  const fitNow = contentFitFor(mode, { w, h }, vsize);
  const logged = useRef(false);
  useEffect(() => {
    if (!active || !vsize || logged.current) return;
    logged.current = true;
    const sc = Dimensions.get("screen");
    void logActivity({ tool: "video-fit", cat: "other", summary: fitLine({ w: sc.width * sc.scale, h: sc.height * sc.scale }, { w: w * sc.scale, h: h * sc.scale }, vsize, mode, fitNow) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, vsize]);
  const shown = scrub ?? (dur ? Math.min(1, cur / dur) : 0);
  const at = (x: number) => Math.max(0, Math.min(1, x / barW));
  return (
    <View style={{ height: h, width: w }}>
      <GestureDetector gesture={Gesture.Simultaneous(pinch, Gesture.Exclusive(dbl, tap))}>
        <View style={{ height: h, width: w }}>
          <VideoView player={player} nativeControls={false} contentFit={fitNow} pointerEvents="none" onFirstFrameRender={() => { setFirstFrame(true); openTook("video", Date.now() - t0.current); }} style={{ height: h, width: w }} />
          {!firstFrame && poster ? <ExpoImage source={{ uri: poster }} contentFit={fitNow === "fill" ? "fill" : fitNow} pointerEvents="none" style={{ height: h, left: 0, position: "absolute", top: 0, width: w }} /> : null}
        </View>
      </GestureDetector>
      {flash ? (
        <View pointerEvents="none" style={styles.flash}>
          <Text style={styles.flashText}>{flash}</Text>
        </View>
      ) : null}
      {chrome ? (
        <View style={[styles.vbar, land ? { paddingBottom: 16, paddingLeft: 16, paddingRight: 90 } : null]}>
          <View style={styles.seekRow}>
            <Text style={styles.time}>{clock(scrub != null ? scrub * dur : cur)}</Text>
            <View
              onLayout={(e) => setBarW(e.nativeEvent.layout.width || 1)}
              onStartShouldSetResponder={() => true}
              onMoveShouldSetResponder={() => true}
              onResponderTerminationRequest={() => false}
              onResponderGrant={(e) => { onPoke(); setScrub(at(e.nativeEvent.locationX)); }}
              onResponderMove={(e) => { onPoke(); setScrub(at(e.nativeEvent.locationX)); }}
              onResponderRelease={(e) => {
                const r = at(e.nativeEvent.locationX);
                if (dur) player.currentTime = r * dur;
                setScrub(null);
                onPoke();
              }}
              style={styles.seekHit}
            >
              <View pointerEvents="none" style={styles.track}>
                <View style={[styles.fill, { width: `${shown * 100}%` }]} />
              </View>
            </View>
            <Text style={styles.time}>{clock(dur)}</Text>
          </View>
          <View style={styles.vrow}>
            <View style={styles.vleft}>
              {land ? actions : (
                <View style={{ flexDirection: "row" }}>
                  {onPrev ? <Pressable accessibilityRole="button" accessibilityLabel="Previous video" onPress={() => { onPoke(); onPrev(); }} style={styles.small}><MaterialIcons name="skip-previous" size={26} color="#FFFFFF" /></Pressable> : null}
                  {onNext ? <Pressable accessibilityRole="button" accessibilityLabel="Next video" onPress={() => { onPoke(); onNext(); }} style={styles.small}><MaterialIcons name="skip-next" size={26} color="#FFFFFF" /></Pressable> : null}
                </View>
              )}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={playing ? "Pause" : "Play"} onPress={() => { onPoke(); if (playing) player.pause(); else player.play(); }} style={styles.big}>
              <MaterialIcons name={playing ? "pause" : "play-arrow"} size={40} color="#1F1D1B" />
            </Pressable>
            <View style={[styles.vside, { flexDirection: "row", justifyContent: "flex-end" }]}>
              <Pressable accessibilityRole="button" accessibilityLabel={modeLabel(mode)} onPress={cycle} style={styles.small}>
                <MaterialIcons name={mode === "fit" ? "fit-screen" : mode === "stretch" ? "open-in-full" : "crop"} size={24} color="#FFFFFF" />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={land ? "Upright" : "Turn sideways"} onPress={() => { onPoke(); onTurn(); }} style={styles.small}>
                <MaterialIcons name="screen-rotation" size={24} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** Looks at pictures, plays videos and music inside Diablo, full screen. Tap shows or hides the controls; swipe sideways for the next file. */
type ViewerProps = {
  items: ViewItem[];
  index: number;
  onClose: () => void;
  onShare?: (path: string) => void;
  onSend?: (path: string) => void;
  onOpenOther?: (path: string) => void;
  /** Left out for a file that came from another app: Diablo never deletes someone else's file. */
  onDelete?: (path: string) => void;
};

function ViewerBody({
  items,
  index,
  onClose,
  onShare,
  onSend,
  onOpenOther,
  onDelete,
}: ViewerProps) {
  // Music goes to the music player (queue, next, previous, plays on). The viewer is only for pictures and videos.
  const songs = items.filter((i) => kindOf({ name: i.name, dir: false }) === "audio");
  const first = items[index];
  const isSong = !!first && kindOf({ name: first.name, dir: false }) === "audio";
  useEffect(() => {
    if (!isSong) return;
    const list = songs.length ? songs : [first];
    playQueue(list, Math.max(0, list.findIndex((x) => x.path === first.path)));
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const posRef = useRef(0);
  const [scrubbing, setScrubbing] = useState(false);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const width = box.w;
  const area = box.h;
  const height = area;
  const [at, setAt] = useState(index);
  const ref = useRef<FlatList<ViewItem>>(null);
  const cur = items[at];
  const [rots, setRots] = useState<Record<string, number>>({});
  const [show, setShow] = useState(false);
  const [chrome, setChrome] = useState(true);
  const [menu, setMenu] = useState(false);
  const [poke, setPoke] = useState(0);
  const [wide, setWide] = useState<Record<string, boolean>>({});
  const [turned, setTurned] = useState<Record<string, boolean>>({});
  const kind = cur ? kindOf({ name: cur.name, dir: false }) : "other";
  const isPic = kind === "image";
  const isVid = kind === "video";
  const land = isVid && cur ? (turned[cur.path] ?? wide[cur.path] ?? false) : false;
  const bump = () => setPoke((n) => n + 1);
  const sideActions = isVid && land;
  useEffect(() => {
    try { nativeMedia()?.immersive?.(isVid); } catch { /* the phone buttons just stay */ }
  }, [isVid]);
  useEffect(() => () => {
    try { nativeMedia()?.immersive?.(false); } catch { /* ignore */ }
  }, []);
  const actionButtons = (
    <>
      {onSend ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={() => cur && onSend(cur.path)} style={styles.small}>
          <MaterialIcons name="send" size={22} color="#FFFFFF" />
        </Pressable>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel="More" onPress={() => { setMenu((v) => !v); bump(); }} style={styles.small}>
        <MaterialIcons name="more-vert" size={24} color="#FFFFFF" />
      </Pressable>
    </>
  );
  const toggle = () => {
    setMenu(false);
    setChrome((v) => !v);
    bump();
  };
  // Controls hide by themselves after about 3 seconds.
  useEffect(() => {
    if (!chrome || menu) return;
    const t = setTimeout(() => setChrome(false), 3000);
    return () => clearTimeout(t);
  }, [chrome, menu, poke, at]);
  // Wide videos turn the phone sideways; everything else is upright. Back to upright when the viewer closes.
  useEffect(() => {
    try { nativeVoid("screenTurn", land); } catch { /* upright is fine */ }
  }, [land]);
  useEffect(() => () => {
    try { nativeVoid("screenTurn", false); } catch { /* ignore */ }
  }, []);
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
  const act = (fn: () => void) => () => {
    setMenu(false);
    fn();
  };
  // The phone's back button closes the menu first, then the viewer.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (menu) setMenu(false);
      else onClose();
      return true;
    });
    return () => sub.remove();
  }, [menu, onClose]);
  if (isSong) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: "#000000", elevation: 50, zIndex: 50 }]}>
    <GestureHandlerRootView style={{ flex: 1 }}>
    <StatusBar hidden={!chrome} />
    <View style={styles.wrap} onLayout={(e) => setBox({ w: Math.floor(e.nativeEvent.layout.width), h: Math.floor(e.nativeEvent.layout.height) })}>
      {area > 0 && width > 0 ? <FlatList
        key={`${width}x${area}`}
        ref={ref}
        data={items}
        horizontal
        scrollEnabled={!scrubbing && !isVid}
        pagingEnabled
        initialScrollIndex={at}
        getItemLayout={(_, i) => ({ index: i, length: width, offset: width * i })}
        keyExtractor={(i) => i.path}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => { setAt(Math.round(e.nativeEvent.contentOffset.x / width)); setMenu(false); }}
        onScrollBeginDrag={() => setShow(false)}
        windowSize={5}
        renderItem={({ item, index: i }) => {
          const k = kindOf({ name: item.name, dir: false });
          const near = Math.abs(i - at) <= 1;
          return (
            <View style={{ alignItems: "center", height, justifyContent: "center", width }}>
              {!near ? null : k === "image" ? (
                <Picture uri={uris[i]} path={item.path} w={width} h={height} rot={rots[item.path] ?? 0} onTap={toggle} />
              ) : k === "video" ? (
                i === at ? (
                  <Clip
                    uri={uris[i]}
                    path={item.path}
                    w={width}
                    h={height}
                    active
                    chrome={chrome}
                    land={land}
                    onTap={toggle}
                    onPoke={bump}
                    onTurn={() => setTurned((t) => ({ ...t, [item.path]: !(t[item.path] ?? wide[item.path] ?? false) }))}
                    onWide={(v) => setWide((m) => ({ ...m, [item.path]: v }))}
                    onPos={(p) => { posRef.current = p; }}
                    onScrub={setScrubbing}
                    actions={actionButtons}
                    onPrev={at > 0 ? () => { ref.current?.scrollToIndex({ index: at - 1, animated: false }); setAt(at - 1); setMenu(false); } : undefined}
                    onNext={at < items.length - 1 ? () => { ref.current?.scrollToIndex({ index: at + 1, animated: false }); setAt(at + 1); setMenu(false); } : undefined}
                  />
                ) : null
              ) : (
                <View />
              )}
            </View>
          );
        }}
      /> : null}
      {chrome ? (
        <View pointerEvents="box-none" style={styles.top}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.round}>
            <MaterialIcons name="arrow-back" size={22} color="#FFFFFF" />
          </Pressable>
          <View style={{ flex: 1 }}>
            {items.length > 1 ? <Text style={styles.count}>{at + 1} / {items.length}</Text> : null}
          </View>
          {sideActions ? null : (
            <>
              {onSend ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={() => cur && onSend(cur.path)} style={styles.round}>
                  <MaterialIcons name="send" size={20} color="#FFFFFF" />
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="button" accessibilityLabel="More" onPress={() => { setMenu((v) => !v); bump(); }} style={styles.round}>
                <MaterialIcons name="more-vert" size={22} color="#FFFFFF" />
              </Pressable>
            </>
          )}
        </View>
      ) : null}
      {chrome && menu ? (
        <View style={[styles.menu, sideActions ? { bottom: 110, left: 16, right: undefined, top: undefined } : null]}>
          <Text numberOfLines={1} style={styles.menuName}>{cur?.name}</Text>
          {isPic ? (
            <Pressable accessibilityRole="button" onPress={act(() => cur && setRots((r) => ({ ...r, [cur.path]: ((r[cur.path] ?? 0) + 1) % 4 })))} style={styles.menuRow}>
              <MaterialIcons name="rotate-right" size={20} color="#FFFFFF" />
              <Text style={styles.actText}>Rotate</Text>
            </Pressable>
          ) : null}
          {isPic && items.length > 1 ? (
            <Pressable accessibilityRole="button" onPress={act(() => { setShow((v) => !v); setChrome(false); })} style={styles.menuRow}>
              <MaterialIcons name={show ? "pause" : "slideshow"} size={20} color="#FFFFFF" />
              <Text style={styles.actText}>{show ? "Stop slideshow" : "Slideshow"}</Text>
            </Pressable>
          ) : null}
          {isVid ? (
            <Pressable accessibilityRole="button" onPress={act(() => {
              const vids = items.filter((x) => kindOf({ name: x.name, dir: false }) === "video");
              const idx = Math.max(0, vids.findIndex((x) => x.path === cur?.path));
              playQueue(vids, idx, posRef.current);
              onClose();
            })} style={styles.menuRow}>
              <MaterialIcons name="headphones" size={20} color="#FFFFFF" />
              <Text style={styles.actText}>Listen only</Text>
            </Pressable>
          ) : null}
          {onShare && !isVid ? (
            <Pressable accessibilityRole="button" onPress={act(() => cur && onShare(cur.path))} style={styles.menuRow}>
              <MaterialIcons name="share" size={20} color="#FFFFFF" />
              <Text style={styles.actText}>Share</Text>
            </Pressable>
          ) : null}
          {onOpenOther ? (
            <Pressable accessibilityRole="button" onPress={act(() => cur && onOpenOther(cur.path))} style={styles.menuRow}>
              <MaterialIcons name="open-in-new" size={20} color="#FFFFFF" />
              <Text style={styles.actText}>Open in another app</Text>
            </Pressable>
          ) : null}
          {onDelete && !isVid ? (
            <>
              <View style={styles.menuLine} />
              <Pressable accessibilityRole="button" onPress={act(() => cur && onDelete(cur.path))} style={styles.menuRow}>
                <MaterialIcons name="delete-outline" size={20} color="#FFFFFF" />
                <Text style={styles.actText}>Delete…</Text>
              </Pressable>
            </>
          ) : null}
        </View>
      ) : null}
    </View>
    </GestureHandlerRootView>
    </View>
  );
}

let current: ViewerProps | null = null;
const listeners = new Set<() => void>();
const publish = (p: ViewerProps | null) => {
  current = p;
  listeners.forEach((f) => f());
};

/** Opens the full-screen viewer. The viewer itself is drawn by ViewerHost (in the app's root layout) so that it can hide the phone's own buttons. */
export function FileViewer(p: ViewerProps) {
  useEffect(() => {
    publish(p);
  });
  useEffect(() => () => publish(null), []);
  return null;
}

export function ViewerHost() {
  const p = useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => current,
  );
  return p ? <ViewerBody {...p} /> : null;
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: "#000000", flex: 1, overflow: "hidden" },
  top: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.45)", flexDirection: "row", gap: 12, left: 0, paddingHorizontal: 16, paddingBottom: 8, paddingTop: 8 + (StatusBar.currentHeight ?? 24), position: "absolute", right: 0, top: 0 },
  round: { alignItems: "center", backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  count: { color: "#A19D96", fontSize: 12 },
  actText: { color: "#FFFFFF", fontSize: 14 },
  menu: { backgroundColor: "rgba(31,29,27,0.96)", borderRadius: 12, padding: 8, position: "absolute", right: 16, top: 8 + 42 + 8 + (StatusBar.currentHeight ?? 24), width: 230 },
  menuName: { color: "#A19D96", fontSize: 12, paddingHorizontal: 8, paddingVertical: 4 },
  menuLine: { backgroundColor: "rgba(255,255,255,0.16)", height: 1, marginVertical: 4 },
  menuRow: { alignItems: "center", flexDirection: "row", gap: 12, padding: 12 },
  vbar: { backgroundColor: "rgba(0,0,0,0.45)", bottom: 0, gap: 8, left: 0, padding: 12, paddingBottom: 12 + NAV_PAD, position: "absolute", right: 0 },
  seekRow: { alignItems: "center", flexDirection: "row", gap: 12 },
  seekHit: { flex: 1, justifyContent: "center", paddingVertical: 12 },
  vrow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  vside: { alignItems: "flex-end", width: 104 },
  vleft: { alignItems: "center", flexDirection: "row", gap: 8, width: 104 },
  flash: { alignItems: "center", bottom: 0, justifyContent: "center", left: 0, position: "absolute", right: 0, top: 0 },
  flashText: { backgroundColor: "rgba(0,0,0,0.6)", borderRadius: 999, color: "#FFFFFF", fontSize: 18, paddingHorizontal: 20, paddingVertical: 12 },
  msg: { color: "#A19D96", fontSize: 14, paddingHorizontal: 28, textAlign: "center" },
  track: { backgroundColor: "rgba(255,255,255,0.2)", borderRadius: 999, height: 12, overflow: "hidden", width: "100%" },
  fill: { backgroundColor: "#FFFFFF", height: 12 },
  time: { color: "#A19D96", fontSize: 12 },
  small: { alignItems: "center", height: 48, justifyContent: "center", width: 48 },
  big: { alignItems: "center", backgroundColor: "#FFFFFF", borderRadius: 999, height: 68, justifyContent: "center", width: 68 },
});
