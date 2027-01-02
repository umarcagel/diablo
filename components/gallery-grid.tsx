/**
 * The picture-gallery look for the Files category screens: pictures grouped under sticky date headings in a tight grid, and folder
 * tiles (a red folder with the newest file peeking out, the name, the count and size) for everything else. A fast-scroll handle
 * with a date bubble, tap-a-date-to-select-that-day, pinned folders and a "Recent" strip complete it. It only arranges what it
 * is given; opening, selecting and every other action are handed back unchanged.
 */
import { MaterialIcons } from "@expo/vector-icons";
import { useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { Animated, FlatList, PanResponder, Pressable, ScrollView, StyleSheet, Text, View, type FlatListProps, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";

import { logActivity } from "@/lib/activity";
import { touched } from "@/lib/calm";
import { LOOK } from "@/constants/look";
import { albumRows, dateRows, groupByDate, groupByFolder, headIndexes, inAlbum, recentOf, rowLabels, sizeText, type Album, type GallerySort, type GridRow } from "@/shared/gallery-view";
import { kindOf, type FileItem } from "@/shared/files";

type AnyRow = GridRow<FileItem | Album>;

type Props = {
  mode: "dates" | "folders";
  items: FileItem[];
  /** The folder tile that is open, or null for the tiles themselves. */
  album: string | null;
  width: number;
  selected: string[];
  sort: GallerySort;
  reverse: boolean;
  pinned: string[];
  /** Show the "Recent" strip above the folder tiles (documents and the like). */
  showRecent: boolean;
  onOpen: (i: FileItem) => void;
  onToggle: (i: FileItem) => void;
  onOpenAlbum: (path: string) => void;
  /** Ticks or unticks a whole set of files (a day, or everything in a folder). */
  onToggleAlbum: (files: FileItem[]) => void;
  /** Long-press on a folder tile. */
  onAlbumMenu: (a: Album) => void;
  /** A file's small picture: a real thumbnail for pictures and videos, an icon for the rest. `px` is the sharpness to ask for. */
  thumb: (i: FileItem, size: number, radius: number) => ReactNode;
  /** Just the file-type icon (no box). */
  icon: (i: FileItem, size: number) => ReactNode;
  listProps: Partial<FlatListProps<AnyRow>>;
  listRef: MutableRefObject<FlatList<AnyRow> | null>;
  empty: ReactNode;
  footer: ReactNode;
};

const COLS = 4;
const SIDE = 8;
const FRONT = "rgba(163,22,33,0.16)";
/** Height of a date heading in the picture grid. Every row of that grid has a height known in advance, so the list never has to guess. */
const HEAD_H = 48;

/** A folder drawn in the app's crimson: a back panel with a tab, the newest file peeking out, and a front panel. */
function FolderArt({ album, size, p }: { album: Album; size: number; p: Props }) {
  const media = kindOf(album.cover) === "image" || kindOf(album.cover) === "video";
  const top = Math.round(size * 0.09);
  return (
    <View style={{ height: size, width: size }}>
      <View style={[s.abs, { borderColor: LOOK.accent, borderTopLeftRadius: 5, borderTopRightRadius: 5, borderWidth: 2, height: top + 4, left: 0, top: 0, width: Math.round(size * 0.36) }]} />
      <View style={[s.abs, { backgroundColor: FRONT, borderColor: LOOK.accent, borderRadius: 5, borderWidth: 2, bottom: 0, left: 0, overflow: "hidden", top, width: size, alignItems: "center", justifyContent: "center" }]}>
        {media ? p.thumb(album.cover, size - 4, 0) : p.icon(album.cover, Math.round(size * 0.46))}
      </View>
      {album.fresh > 0 ? (
        <View style={s.badge}>
          <Text style={s.badgeText}>{album.fresh > 99 ? "99+" : album.fresh} new</Text>
        </View>
      ) : null}
    </View>
  );
}

/** A thin handle on the right edge: drag it to jump through a long list, with the date or letter you are at shown in a bubble. */
function FastScroller({ listRef, labels, metrics, pos, onGlide }: { listRef: MutableRefObject<FlatList<AnyRow> | null>; labels: string[]; metrics: MutableRefObject<{ y: number; content: number; view: number }>; pos: Animated.Value; onGlide: () => void }) {
  const [bubble, setBubble] = useState<string | null>(null);
  const [trackH, setTrackH] = useState(0);
  const HANDLE = 44;

  const trackRef = useRef<View | null>(null);
  const trackTop = useRef<number | null>(null); // where the track starts on the screen, in the same units as the finger's position
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jump = (y: number) => {
    onGlide();
    const room = Math.max(1, trackH - HANDLE);
    const f = Math.min(1, Math.max(0, (y - HANDLE / 2) / room));
    pos.setValue(f);
    const m = metrics.current;
    if (f >= 0.985) {
      // The very end: go there, and once more a moment later, because rows near the end are measured only when they appear.
      listRef.current?.scrollToEnd({ animated: false });
      if (settle.current) clearTimeout(settle.current);
      settle.current = setTimeout(() => listRef.current?.scrollToEnd({ animated: false }), 90);
    } else {
      listRef.current?.scrollToOffset({ offset: f <= 0.01 ? 0 : f * Math.max(0, m.content - m.view), animated: false });
    }
    setBubble(labels[Math.round(f * Math.max(0, labels.length - 1))] || null);
  };
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          // The finger is measured from the top of the track (not from inside the handle, which moves), so the handle follows it exactly.
          const py = e.nativeEvent.pageY;
          trackTop.current = null;
          trackRef.current?.measure((_x, _y, _w, _h, _px, top) => { trackTop.current = top; jump(py - top); });
        },
        onPanResponderMove: (_e, g) => { if (trackTop.current !== null) jump(g.moveY - trackTop.current); },
        onPanResponderRelease: () => setBubble(null),
        onPanResponderTerminate: () => setBubble(null),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [labels, trackH],
  );
  return (
    <View ref={trackRef} collapsable={false} style={s.scrollTrack} onLayout={(e: LayoutChangeEvent) => setTrackH(e.nativeEvent.layout.height)} {...responder.panHandlers}>
      <Animated.View style={[s.handle, { transform: [{ translateY: pos.interpolate({ inputRange: [0, 1], outputRange: [0, Math.max(0, trackH - HANDLE)] }) }] }]}>
        <MaterialIcons name="drag-handle" size={18} color="#FFFFFF" style={{ transform: [{ rotate: "90deg" }] }} />
        {bubble ? (
          <View style={s.bubble} pointerEvents="none">
            <Text style={s.bubbleText}>{bubble}</Text>
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}

export function GalleryGrid(p: Props) {
  const media = (i: FileItem) => kindOf(i) === "image" || kindOf(i) === "video";
  const tiles = p.mode === "folders" && p.album === null;
  const files = p.album !== null ? inAlbum(p.items, p.album) : p.items;
  const dated = !tiles && files.every(media);
  const [gw, setGw] = useState(0);
  const avail = gw > 0 ? gw : p.width;
  const cell = Math.floor((avail - SIDE * 2) / COLS);
  const tile = Math.floor((avail - SIDE * 2) / 3);
  const metrics = useRef({ y: 0, content: 1, view: 1 });
  const pos = useRef(new Animated.Value(0)).current;
  const lastPos = useRef(0);
  const [long, setLong] = useState(false);
  const measure = () => {
    const m = metrics.current;
    const isLong = m.content > m.view * 2.5;
    setLong((was) => (was === isLong ? was : isLong));
  };

  const albums = useMemo(() => (tiles ? groupByFolder(p.items, { sort: p.sort, reverse: p.reverse, pinned: p.pinned }) : []), [tiles, p.items, p.sort, p.reverse, p.pinned]);
  const rows: AnyRow[] = useMemo(() => {
    if (tiles) return albumRows(albums, 3);
    const groups = groupByDate(files, new Date(), p.sort, p.reverse);
    if (dated) return dateRows(groups, COLS);
    if (p.mode === "dates") return dateRows(groups, 3);
    const sorted = groups.flatMap((g) => g.items);
    const out: AnyRow[] = [];
    for (let n = 0; n * 3 < sorted.length; n++) out.push({ type: "row", key: `n-${n}`, items: sorted.slice(n * 3, n * 3 + 3) });
    return out;
  }, [tiles, albums, files, dated, p.mode, p.sort, p.reverse]);
  // The picture grid: every row (heading or pictures) has a height known in advance, so positions are exact and nothing shifts while you scroll.
  const fixed = dated;
  const layout = useMemo(() => {
    if (!fixed) return null;
    const lens = rows.map((r) => (r.type === "head" ? HEAD_H : cell));
    const offs: number[] = new Array(lens.length);
    let at = 0;
    for (let i = 0; i < lens.length; i++) { offs[i] = at; at += lens[i]; }
    return { lens, offs };
  }, [fixed, rows, cell]);
  const heads = useMemo(() => (fixed ? [] : headIndexes(rows)), [rows, fixed]);
  const glideAt = useRef(0);
  const glide = () => { glideAt.current = Date.now(); p.listProps.onScrollBeginDrag?.(undefined as never); };
  const jumpLogged = useRef(0);
  const labels = useMemo(() => rowLabels(rows), [rows]);
  const recent = useMemo(() => (tiles && p.showRecent ? recentOf(p.items, 10) : []), [tiles, p.showRecent, p.items]);

  const renderRow = ({ item: r }: { item: AnyRow }) => {
    if (r.type === "head") {
      const allOn = r.files.length > 0 && r.files.every((x) => p.selected.includes(x.path));
      return (
        <Pressable accessibilityRole="button" accessibilityLabel={`${r.title}, ${r.count} files. Tap to select this day`} onPress={() => p.onToggleAlbum(r.files)} style={fixed ? [s.head, s.headFixed] : s.head}>
          <Text numberOfLines={1} allowFontScaling={!fixed} style={s.headText}>{r.title}</Text>
          <Text style={s.headCount}>{r.count.toLocaleString()}</Text>
          {p.selected.length ? <MaterialIcons name={allOn ? "check-circle" : "radio-button-unchecked"} size={22} color={allOn ? LOOK.accent : LOOK.faint} style={{ marginLeft: "auto" }} /> : null}
        </Pressable>
      );
    }
    if (tiles) {
      return (
        <View style={s.row}>
          {(r.items as Album[]).map((a) => {
            const allOn = a.items.length > 0 && a.items.every((x) => p.selected.includes(x.path));
            const art = tile - 16;
            return (
              <Pressable
                key={a.path}
                accessibilityRole="button"
                accessibilityLabel={`${a.name}, ${a.count} files`}
                onPress={() => (p.selected.length ? p.onToggleAlbum(a.items) : p.onOpenAlbum(a.path))}
                onLongPress={() => p.onAlbumMenu(a)}
                style={[s.tileWrap, { width: tile }]}
              >
                <FolderArt album={a} size={art} p={p} />
                {p.selected.length ? <MaterialIcons name={allOn ? "check-circle" : "radio-button-unchecked"} size={22} color={allOn ? LOOK.accent : "#FFFFFF"} style={s.check} /> : null}
                <View style={s.nameRow}>
                  {a.pinned ? <MaterialIcons name="push-pin" size={14} color={LOOK.accent} /> : null}
                  <Text numberOfLines={1} style={s.tileName}>{a.name}</Text>
                </View>
                <Text numberOfLines={1} style={s.tileCount}>{a.count.toLocaleString()} · {sizeText(a.bytes)}</Text>
              </Pressable>
            );
          })}
        </View>
      );
    }
    return (
      <View style={fixed ? [s.row, { height: cell, overflow: "hidden" }] : s.row}>
        {(r.items as FileItem[]).map((i) => {
          const on = p.selected.includes(i.path);
          const named3 = !dated;
          const size = named3 ? tile - 12 : cell - 2;
          return (
            <Pressable key={i.path} accessibilityRole="button" accessibilityLabel={i.name} onPress={() => p.onOpen(i)} onLongPress={() => p.onToggle(i)} style={named3 ? [s.tileWrap, { width: tile }] : { padding: 1, width: cell }}>
              <View style={fixed ? { height: size, overflow: "hidden", width: size } : undefined}>
                {p.thumb(i, size, named3 ? 12 : 4)}
                {!named3 && kindOf(i) === "video" ? <MaterialIcons name="play-circle-outline" size={22} color="#FFFFFF" style={s.play} /> : null}
                {p.selected.length ? <MaterialIcons name={on ? "check-circle" : "radio-button-unchecked"} size={22} color={on ? LOOK.accent : "#FFFFFF"} style={s.check} /> : null}
              </View>
              {named3 ? <Text numberOfLines={2} style={s.fileName}>{i.name}</Text> : null}
            </Pressable>
          );
        })}
      </View>
    );
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    touched();
    const m = metrics.current;
    const before = m.y;
    m.y = e.nativeEvent.contentOffset.y;
    // A list that moves a long way by itself (not by your finger, not by the handle) is written to the Activity log, numbers only, once in a while.
    if (Math.abs(m.y - before) > m.view * 3 && Date.now() - glideAt.current > 1500 && Date.now() - jumpLogged.current > 600_000 && before > 0) {
      jumpLogged.current = Date.now();
      void logActivity({ tool: "smoothness", cat: "other", summary: `A list of ${files.length} files moved by itself from ${Math.round((before / Math.max(1, m.content)) * 100)}% to ${Math.round((m.y / Math.max(1, m.content)) * 100)}% of its length` });
    }
    const to = Math.min(1, Math.max(0, m.y / Math.max(1, m.content - m.view)));
    if (Math.abs(to - lastPos.current) > 0.002 || to === 0 || to === 1) { lastPos.current = to; pos.setValue(to); } // the fast-scroll bar needs no more than that
    p.listProps.onScroll?.(e);
  };

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setGw(Math.floor(e.nativeEvent.layout.width))}>
      <FlatList
        initialNumToRender={10}
        maxToRenderPerBatch={6}
        updateCellsBatchingPeriod={40}
        windowSize={7}
        {...p.listProps}
        ref={p.listRef}
        data={rows}
        keyExtractor={(r) => r.key}
        renderItem={renderRow}
        stickyHeaderIndices={heads}
        getItemLayout={layout ? (_d, i) => ({ length: layout.lens[i], offset: layout.offs[i], index: i }) : undefined}
        removeClippedSubviews={false}
        onScroll={onScroll}
        scrollEventThrottle={32}
        onContentSizeChange={(w, h) => { metrics.current.content = h; measure(); p.listProps.onContentSizeChange?.(w, h); }}
        onLayout={(e) => { metrics.current.view = e.nativeEvent.layout.height; measure(); }}
        ListHeaderComponent={recent.length >= 3 ? (
          <View style={s.recent}>
            <Text style={s.recentTitle}>Recent</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {recent.map((i) => (
                <Pressable key={i.path} accessibilityRole="button" accessibilityLabel={i.name} onPress={() => p.onOpen(i)} style={s.recentCell}>
                  {p.icon(i, 40)}
                  <Text numberOfLines={2} style={s.recentName}>{i.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}
        ListFooterComponent={p.footer as never}
        ListEmptyComponent={p.empty as never}
      />
      {long ? <FastScroller listRef={p.listRef} labels={labels} metrics={metrics} pos={pos} onGlide={glide} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  abs: { position: "absolute" },
  headFixed: { height: HEAD_H, paddingBottom: 0, paddingTop: 8 },
  head: { alignItems: "center", backgroundColor: LOOK.bg, flexDirection: "row", gap: 8, paddingBottom: 4, paddingHorizontal: 12, paddingTop: 12 },
  headText: { color: LOOK.accent, fontSize: 20, fontWeight: "800" },
  headCount: { color: LOOK.muted, fontSize: 14 },
  row: { flexDirection: "row", paddingHorizontal: 8 },
  tileWrap: { alignItems: "center", padding: 8 },
  nameRow: { alignItems: "center", flexDirection: "row", gap: 2, marginTop: 4 },
  tileName: { color: LOOK.ink, flexShrink: 1, fontSize: 15, fontWeight: "700", textAlign: "center" },
  tileCount: { color: LOOK.muted, fontSize: 12 },
  fileName: { color: LOOK.ink, fontSize: 13, marginTop: 4, textAlign: "center", width: "100%" },
  check: { position: "absolute", right: 12, top: 12 },
  play: { bottom: 4, left: 4, position: "absolute" },
  badge: { backgroundColor: LOOK.accent, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2, position: "absolute", right: -2, top: -2 },
  badgeText: { color: "#FFFFFF", fontSize: 10, fontWeight: "700" },
  recent: { paddingBottom: 4, paddingHorizontal: 12, paddingTop: 8 },
  recentTitle: { color: LOOK.accent, fontSize: 16, fontWeight: "800", marginBottom: 4 },
  recentCell: { alignItems: "center", marginRight: 8, width: 84 },
  recentName: { color: LOOK.ink, fontSize: 11, marginTop: 2, textAlign: "center" },
  scrollTrack: { bottom: 0, position: "absolute", right: 0, top: 0, width: 36 },
  handle: { alignItems: "center", backgroundColor: "rgba(31,29,27,0.55)", borderBottomLeftRadius: 16, borderTopLeftRadius: 16, height: 44, justifyContent: "center", position: "absolute", right: 0, width: 24 },
  bubble: { backgroundColor: LOOK.accent, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, position: "absolute", right: 32, top: -8, width: 120 },
  bubbleText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700", textAlign: "center" },
});
