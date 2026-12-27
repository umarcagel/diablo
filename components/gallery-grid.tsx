/**
 * The picture-gallery look for the Files category screens: pictures grouped under their date in a tight grid, and folder tiles
 * (a rounded cover of the newest file, the folder name and the count) for videos, documents and the rest. It only arranges what
 * it is given; opening, selecting and every other action are handed back unchanged.
 */
import { MaterialIcons } from "@expo/vector-icons";
import { FlatList, Pressable, StyleSheet, Text, View, type FlatListProps } from "react-native";
import type { ReactNode } from "react";

import { albumRows, dateRows, groupByDate, groupByFolder, inAlbum, type Album, type GridRow } from "@/shared/gallery-view";
import { kindOf, type FileItem } from "@/shared/files";

type Props = {
  mode: "dates" | "folders";
  items: FileItem[];
  /** The folder tile that is open, or null for the tiles themselves. */
  album: string | null;
  width: number;
  selected: string[];
  onOpen: (i: FileItem) => void;
  onToggle: (i: FileItem) => void;
  onOpenAlbum: (path: string) => void;
  onToggleAlbum: (files: FileItem[]) => void;
  /** Draws a file's small picture (a real thumbnail for pictures and videos, an icon for the rest). */
  thumb: (i: FileItem, size: number, radius: number) => ReactNode;
  listProps: Partial<FlatListProps<GridRow<FileItem | Album>>>;
  listRef: React.MutableRefObject<FlatList<GridRow<FileItem | Album>> | null>;
  empty: ReactNode;
  footer: ReactNode;
};

const COLS = 4;
const SIDE = 8;

export function GalleryGrid(p: Props) {
  const media = (i: FileItem) => kindOf(i) === "image" || kindOf(i) === "video";
  const tiles = p.mode === "folders" && p.album === null;
  const files = p.album !== null ? inAlbum(p.items, p.album) : p.items;
  const dated = !tiles && files.every(media);
  const rows: GridRow<FileItem | Album>[] = tiles
    ? albumRows(groupByFolder(p.items), 3)
    : dated
      ? dateRows(groupByDate(files), COLS)
      : []; // documents inside a folder use the named cells below
  const cell = Math.floor((p.width - SIDE * 2) / COLS);
  const tile = Math.floor((p.width - SIDE * 2) / 3);
  const named: GridRow<FileItem | Album>[] = !tiles && !dated ? namedRows(files) : [];

  function namedRows(list: FileItem[]): GridRow<FileItem | Album>[] {
    if (p.mode === "dates") return dateRows(groupByDate(list), 3);
    const out: GridRow<FileItem | Album>[] = [];
    for (let n = 0; n * 3 < list.length; n++) out.push({ type: "row", key: `n-${n}`, items: list.slice(n * 3, n * 3 + 3) });
    return out;
  }

  const renderRow = ({ item: r }: { item: GridRow<FileItem | Album> }) => {
    if (r.type === "head") {
      return (
        <View style={s.head}>
          <Text style={s.headText}>{r.title}</Text>
        </View>
      );
    }
    if (tiles) {
      return (
        <View style={s.row}>
          {(r.items as Album[]).map((a) => {
            const allOn = a.items.length > 0 && a.items.every((x) => p.selected.includes(x.path));
            return (
              <Pressable
                key={a.path}
                accessibilityRole="button"
                accessibilityLabel={`${a.name}, ${a.count} files`}
                onPress={() => (p.selected.length ? p.onToggleAlbum(a.items) : p.onOpenAlbum(a.path))}
                onLongPress={() => p.onToggleAlbum(a.items)}
                style={[s.tileWrap, { width: tile }]}
              >
                <View style={[s.tile, { height: tile - 12, width: tile - 12 }]}>{p.thumb(a.cover, tile - 12, 16)}</View>
                {p.selected.length ? <MaterialIcons name={allOn ? "check-circle" : "radio-button-unchecked"} size={20} color={allOn ? "#A31621" : "#FFFFFF"} style={s.check} /> : null}
                <Text numberOfLines={1} style={s.tileName}>{a.name}</Text>
                <Text style={s.tileCount}>{a.count.toLocaleString()}</Text>
              </Pressable>
            );
          })}
        </View>
      );
    }
    return (
      <View style={s.row}>
        {(r.items as FileItem[]).map((i) => {
          const on = p.selected.includes(i.path);
          const named3 = !dated;
          const size = named3 ? tile - 12 : cell - 2;
          return (
            <Pressable key={i.path} accessibilityRole="button" accessibilityLabel={i.name} onPress={() => p.onOpen(i)} onLongPress={() => p.onToggle(i)} style={named3 ? [s.tileWrap, { width: tile }] : { padding: 1, width: cell }}>
              <View>
                {p.thumb(i, size, named3 ? 12 : 4)}
                {!named3 && kindOf(i) === "video" ? <MaterialIcons name="play-circle-outline" size={20} color="#FFFFFF" style={s.play} /> : null}
                {p.selected.length ? <MaterialIcons name={on ? "check-circle" : "radio-button-unchecked"} size={20} color={on ? "#A31621" : "#FFFFFF"} style={s.check} /> : null}
              </View>
              {named3 ? <Text numberOfLines={2} style={s.tileName}>{i.name}</Text> : null}
            </Pressable>
          );
        })}
      </View>
    );
  };

  return (
    <FlatList
      {...p.listProps}
      ref={p.listRef}
      data={tiles || dated ? rows : named}
      keyExtractor={(r) => r.key}
      renderItem={renderRow}
      ListFooterComponent={p.footer as never}
      ListEmptyComponent={p.empty as never}
    />
  );
}

const s = StyleSheet.create({
  head: { paddingBottom: 4, paddingHorizontal: 12, paddingTop: 12 },
  headText: { color: "#A31621", fontSize: 22, fontWeight: "800" },
  row: { flexDirection: "row", paddingHorizontal: 8 },
  tileWrap: { alignItems: "center", padding: 6 },
  tile: { backgroundColor: "#F0EEE9", borderRadius: 16, overflow: "hidden" },
  tileName: { color: "#1F1D1B", fontSize: 16, marginTop: 4, textAlign: "center", width: "100%" },
  tileCount: { color: "#77736D", fontSize: 14 },
  check: { position: "absolute", right: 8, top: 8 },
  play: { bottom: 4, left: 4, position: "absolute" },
});
