import { MaterialIcons } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { apkStatus, apkTitle, STATUS_TEXT, type ApkRow } from "@/shared/apk";
import { totalSaving, type CleanupCard } from "@/shared/cleanup";
import { CATEGORIES, categoryLabel, fitSegments, HIDDEN_COLOR, LARGE_BYTES, overview, reclaimable, sumBytes, wipesAGroup, type CategoryId, type DupGroup, type Stats } from "@/shared/storage-view";
import { formatBytes } from "@/shared/phone-format";
import { themedLook, themedStyles, useFilesLook } from "@/lib/files-theme";

type IconName = ComponentProps<typeof MaterialIcons>["name"];
export type Space = { free: number; total: number } | null;

/** The first page of Files: shortcuts by type, recent files, downloads and the storage card. */
export function HomePage(p: {
  stats: Stats | null;
  space: Space;
  onCategory: (id: CategoryId) => void;
  onRecent: () => void;
  onAll: () => void;
  onDownloads: () => void;
  onStorage: () => void;
  onBrowse: () => void;
  onRecycle: () => void;
  onHistory: () => void;
  favs: { path: string; label: string }[];
  onFav: (path: string) => void;
  folders?: { path: string; label: string; count?: number }[];
  volumes: { name: string; free: number; total: number }[];
  onVolume: (name: string) => void;
  onCleanup: () => void;
  onWifi: () => void;
  onBackup: () => void;
  onVault: () => void;
}) {
  const used = p.space ? p.space.total - p.space.free : 0;
  const pct = p.space && p.space.total ? Math.round((used / p.space.total) * 100) : 0;
  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      <View style={styles.tiles}>
        {CATEGORIES.filter((c) => c.id !== "archive" && c.id !== "other").map((c) => (
          <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={c.label} onPress={() => p.onCategory(c.id)} style={styles.tile}>
            <View style={[styles.circle, { backgroundColor: c.tint }]}>
              <MaterialIcons name={c.icon as IconName} size={26} color={c.color} />
            </View>
            <Text style={styles.tileLabel}>{c.label}</Text>
            {p.stats ? <Text style={styles.tileCount}>{(p.stats[c.id]?.count ?? 0).toLocaleString()}</Text> : null}
          </Pressable>
        ))}
      </View>

      {p.folders && p.folders.length ? (
        <>
          <Text style={styles.section}>Folders</Text>
          <View style={styles.folderGrid}>
            {p.folders.map((f) => (
              <Pressable key={f.path} accessibilityRole="button" accessibilityLabel={f.label} onPress={() => p.onFav(f.path)} style={styles.folderTile}>
                <MaterialIcons name="folder" size={26} color="#A31621" />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={styles.tileLabelLeft}>{f.label}</Text>
                  {f.count != null ? <Text style={styles.tileCount}>{f.count.toLocaleString()}</Text> : null}
                </View>
              </Pressable>
            ))}
          </View>
          <Pressable accessibilityRole="button" onPress={p.onBrowse} style={styles.allFolders}>
            <Text style={styles.allFoldersText}>All folders</Text>
            <MaterialIcons name="chevron-right" size={18} color="#A31621" />
          </Pressable>
        </>
      ) : null}

      {p.favs.length ? (
        <>
          <Text style={styles.section}>Favorites</Text>
          <View style={styles.group}>
            {p.favs.map((f, i) => (
              <View key={f.path}>
                {i > 0 ? <View style={styles.sep} /> : null}
                <Line icon="star" label={f.label} onPress={() => p.onFav(f.path)} />
              </View>
            ))}
          </View>
        </>
      ) : null}

      <View style={styles.group}>
        <Line icon="schedule" label="Recent files" onPress={p.onRecent} />
        <View style={styles.sep} />
        <Line icon="select-all" label="All files, every type" onPress={p.onAll} />
        <View style={styles.sep} />
        <Line icon="download" label="Downloads" onPress={p.onDownloads} />
        <View style={styles.sep} />
        <Line icon="folder" label="All files on this phone" onPress={p.onBrowse} />
      </View>

      <Pressable accessibilityRole="button" onPress={p.onStorage} style={styles.group}>
        <Text style={styles.big}>Internal storage</Text>
        <Text style={styles.hint}>{p.space ? `${pct}% used` : "Checking…"}</Text>
        {p.space ? (
          <>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.max(2, pct)}%` }]} />
            </View>
            <Text style={styles.hint}>{formatBytes(used)} / {formatBytes(p.space.total)} · Tap for what is using it</Text>
          </>
        ) : null}
      </Pressable>

      {p.volumes.map((v) => (
        <Pressable key={v.name} accessibilityRole="button" onPress={() => p.onVolume(v.name)} style={styles.group}>
          <Text style={styles.big}>{v.name}</Text>
          <Text style={styles.hint}>{v.total ? `${formatBytes(v.total - v.free)} used of ${formatBytes(v.total)} · ${formatBytes(v.free)} free` : "Tap to open"}</Text>
          {v.total ? (
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.max(2, Math.round(((v.total - v.free) / v.total) * 100))}%` }]} />
            </View>
          ) : null}
        </Pressable>
      ))}

      <Text style={styles.section}>Utilities</Text>
      <View style={styles.group}>
        <Line icon="auto-awesome" label="Free up space" onPress={p.onCleanup} />
        <View style={styles.sep} />
        <Line icon="pie-chart-outline" label="Manage storage" onPress={p.onStorage} />
        <View style={styles.sep} />
        <Line icon="wifi" label="Share files over Wi-Fi" onPress={p.onWifi} />
        <View style={styles.sep} />
        <Line icon="android" label="Back up installed apps" onPress={p.onBackup} />
        <View style={styles.sep} />
        <Line icon="lock-outline" label="Private vault" onPress={p.onVault} />
        <View style={styles.sep} />
        <Line icon="delete-outline" label="Recycle folder" onPress={p.onRecycle} />
        <View style={styles.sep} />
        <Line icon="history" label="Recent actions" onPress={p.onHistory} />
      </View>
    </ScrollView>
  );
}

function Line({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.line}>
      <MaterialIcons name={icon} size={22} color="#77736D" />
      <Text style={styles.lineText}>{label}</Text>
      <MaterialIcons name="chevron-right" size={22} color="#A19D96" />
    </Pressable>
  );
}

/** What is using the space, by type, with Large files and Duplicate files like Samsung's Manage storage. */
export function StoragePage(p: {
  stats: Stats | null;
  space: Space;
  largeBytes: number | null;
  dupBytes: number | null;
  loadingDups: boolean;
  onCategory: (id: CategoryId) => void;
  onLarge: () => void;
  onDups: () => void;
  onApps: () => void;
  volumes?: { name: string; free: number; total: number }[];
}) {
  if (!p.stats || !p.space) return <Text style={styles.hint}>Counting your files…</Text>;
  const used = p.space.total - p.space.free;
  const o = overview(p.stats, used, p.space.total);
  const segs = fitSegments(o.segments);
  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      <View style={styles.group}>
        <Text style={styles.hint}>{p.volumes?.length ? "Phone storage" : "Storage"}</Text>
        <Text style={styles.big}>{o.usedPct}% used</Text>
        <Text style={styles.hint}>{formatBytes(used)} / {formatBytes(p.space.total)}</Text>
        <View style={styles.bar}>
          {segs.map((s, i) => (
            <View key={i} style={{ backgroundColor: s.color, flex: s.frac }} />
          ))}
          <View style={{ flex: Math.max(0, 1 - segs.reduce((n, s) => n + s.frac, 0)) }} />
        </View>
        {o.rows.map((r) => (
          <Pressable key={r.id} accessibilityRole="button" onPress={() => p.onCategory(r.id)} style={styles.statRow}>
            <View style={[styles.dot, { backgroundColor: r.color }]} />
            <Text style={styles.lineText}>{r.label}</Text>
            <Text style={styles.hint}>{r.count.toLocaleString()} · {formatBytes(r.bytes)}</Text>
            <MaterialIcons name="chevron-right" size={20} color="#A19D96" />
          </Pressable>
        ))}
        {o.unseenBytes > 0 ? (
          <View style={styles.statRow}>
            <View style={[styles.dot, { backgroundColor: HIDDEN_COLOR }]} />
            <Text style={styles.lineText}>Apps, system and other</Text>
            <Text style={styles.hint}>{formatBytes(o.unseenBytes)}</Text>
          </View>
        ) : null}
        <Pressable accessibilityRole="button" onPress={p.onApps} style={styles.statRow}>
          <View style={[styles.dot, { backgroundColor: HIDDEN_COLOR }]} />
          <Text style={styles.lineText}>What each app uses</Text>
          <MaterialIcons name="chevron-right" size={20} color="#A19D96" />
        </Pressable>
        <Text style={styles.fine}>Without the usage-access switch Diablo can only see your own files, so apps and the system show as one leftover line. “What each app uses” shows the apps when you allow it.</Text>
      </View>

      {(p.volumes ?? []).map((v) => (
        <View key={v.name} style={styles.group}>
          <Text style={styles.hint}>{v.name}</Text>
          <Text style={styles.big}>{v.total ? `${Math.round(((v.total - v.free) / v.total) * 100)}% used` : "In use"}</Text>
          <Text style={styles.hint}>{v.total ? `${formatBytes(v.total - v.free)} / ${formatBytes(v.total)} · ${formatBytes(v.free)} free` : "Size not available"}</Text>
          {v.total ? (
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.max(2, Math.round(((v.total - v.free) / v.total) * 100))}%` }]} />
            </View>
          ) : null}
        </View>
      ))}

      <View style={styles.pair}>
        <Pressable accessibilityRole="button" onPress={p.onDups} style={[styles.group, styles.half]}>
          <MaterialIcons name="content-copy" size={22} color="#77736D" />
          <Text style={styles.lineText}>Duplicate files</Text>
          <Text style={styles.big2}>{p.loadingDups ? "Checking…" : p.dupBytes == null ? "Tap to check" : formatBytes(p.dupBytes)}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={p.onLarge} style={[styles.group, styles.half]}>
          <MaterialIcons name="insert-drive-file" size={22} color="#77736D" />
          <Text style={styles.lineText}>Large files</Text>
          <Text style={styles.big2}>{p.largeBytes == null ? "…" : formatBytes(p.largeBytes)}</Text>
        </Pressable>
      </View>
      <Text style={styles.fine}>Large files are 100 MB or more.</Text>
    </ScrollView>
  );
}

/** Duplicate groups with a one-tap "select the extras". The oldest copy of each is kept. Deleting asks first, in the panel. */
export function DuplicatesPage(p: { groups: DupGroup[] | null; selected: string[]; onToggle: (path: string) => void; onSelectExtras: () => void; onDelete: () => void }) {
  if (!p.groups) return <Text style={styles.hint}>Looking for identical files. This can take a minute on a full phone…</Text>;
  if (!p.groups.length) return <Text style={styles.hint}>No duplicate files found.</Text>;
  const r = reclaimable(p.groups);
  const selBytes = sumBytes(p.groups.flatMap((g) => g.files).filter((f) => p.selected.includes(f.path)));
  const wipes = wipesAGroup(p.groups, p.selected);
  return (
    <>
      <Text style={styles.hint}>{p.groups.length} sets of identical files. Keeping one of each frees {formatBytes(r.bytes)}.</Text>
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" onPress={p.onSelectExtras} style={styles.chip}>
          <Text style={styles.chipText}>Select the extras</Text>
        </Pressable>
        {p.selected.length ? (
          <Pressable accessibilityRole="button" onPress={p.onDelete} style={[styles.chip, styles.chipOn]}>
            <Text style={styles.chipTextOn}>Delete {p.selected.length} · {formatBytes(selBytes)}</Text>
          </Pressable>
        ) : null}
      </View>
      {wipes ? <Text style={[styles.hint, { color: "#A31621" }]}>Careful: every copy of at least one file is selected, so nothing would be left of it.</Text> : null}
      <ScrollView showsVerticalScrollIndicator={false}>
        {p.groups.map((g, i) => (
          <View key={i} style={styles.dupGroup}>
            <Text style={styles.hint}>{formatBytes(g.size)} each · {g.files.length} copies</Text>
            {g.files.map((f) => {
              const on = p.selected.includes(f.path);
              return (
                <Pressable key={f.path} accessibilityRole="button" onPress={() => p.onToggle(f.path)} style={styles.dupRow}>
                  <MaterialIcons name={on ? "check-box" : "check-box-outline-blank"} size={24} color={on ? "#A31621" : "#A19D96"} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={styles.lineText}>{f.name}</Text>
                    <Text numberOfLines={1} style={styles.fine}>{f.path.split("/").slice(0, -1).join("/") || "Phone"} · {f.modified ? new Date(f.modified).toLocaleDateString() : ""}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </ScrollView>
    </>
  );
}

/** Suggestions for freeing space. Each card only opens a list to review; nothing is deleted from here. */
export function CleanupPage({ cards, checking, onCard }: { cards: CleanupCard[]; checking: boolean; onCard: (c: CleanupCard) => void }) {
  const total = totalSaving(cards);
  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      <View style={styles.group}>
        <Text style={styles.big}>{checking ? "Looking for things to clear…" : total > 0 ? `Up to ${formatBytes(total)} could be freed` : "Your phone looks tidy"}</Text>
        <Text style={styles.hint}>Tap a suggestion to review the files. Nothing is deleted until you choose and confirm, and deleted files wait 30 days in the recycle folder.</Text>
      </View>
      {cards.map((c) => (
        <Pressable key={c.id} accessibilityRole="button" onPress={() => onCard(c)} style={styles.group}>
          <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.lineText}>{c.title}</Text>
              <Text style={styles.hint}>{c.hint}</Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text style={styles.big2}>{c.bytes ? formatBytes(c.bytes) : "—"}</Text>
              <Text style={styles.hint}>{c.count.toLocaleString()} item{c.count === 1 ? "" : "s"}</Text>
            </View>
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** Install files with the app name, version and whether the app is already installed. */
export function ApksPage({
  rows,
  selected,
  allowed,
  onToggle,
  onInstall,
  onSelectOld,
  onDelete,
  onAllow,
  onSend,
}: {
  rows: ApkRow[] | null;
  selected: string[];
  allowed: boolean;
  onToggle: (path: string) => void;
  onInstall: (path: string) => void;
  onSelectOld: () => void;
  onDelete: () => void;
  onAllow: () => void;
  onSend?: (paths: string[]) => void;
}) {
  if (!rows) return <Text style={styles.hint}>Reading your install files…</Text>;
  if (!rows.length) return <Text style={styles.hint}>No install files (.apk) found.</Text>;
  const selBytes = rows.filter((r) => selected.includes(r.path)).reduce((n, r) => n + r.size, 0);
  return (
    <>
      {!allowed ? (
        <Pressable accessibilityRole="button" onPress={onAllow} style={[styles.group, { marginTop: 4 }]}>
          <Text style={styles.lineText}>To install apps from here, Android needs one switch</Text>
          <Text style={styles.hint}>Tap to open it, switch on “Allow from this source” for Diablo AI, then come back.</Text>
        </Pressable>
      ) : null}
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" onPress={onSelectOld} style={styles.chip}>
          <Text style={styles.chipText}>Select the ones I no longer need</Text>
        </Pressable>
        {selected.length && onSend ? (
          <Pressable accessibilityRole="button" onPress={() => onSend(selected)} style={styles.chip}>
            <Text style={styles.chipText}>Send {selected.length}</Text>
          </Pressable>
        ) : null}
        {selected.length ? (
          <Pressable accessibilityRole="button" onPress={onDelete} style={[styles.chip, styles.chipOn]}>
            <Text style={styles.chipTextOn}>Delete {selected.length} · {formatBytes(selBytes)}</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView showsVerticalScrollIndicator={false}>
        {rows.map((r) => {
          const on = selected.includes(r.path);
          const st = apkStatus(r);
          return (
            <View key={r.path} style={styles.dupRow}>
              <Pressable accessibilityRole="button" accessibilityLabel="Select" onPress={() => onToggle(r.path)}>
                <MaterialIcons name={on ? "check-box" : "check-box-outline-blank"} size={24} color={on ? "#A31621" : "#A19D96"} />
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => onInstall(r.path)} style={{ flex: 1 }}>
                <Text numberOfLines={1} style={styles.lineText}>{apkTitle(r)}</Text>
                <Text numberOfLines={1} style={styles.fine}>{STATUS_TEXT[st]}{r.installedVersion && st !== "new" ? ` (${r.installedVersion})` : ""} · {formatBytes(r.size)}</Text>
              </Pressable>
              {onSend ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={() => onSend([r.path])} style={styles.chip}>
                  <Text style={styles.chipText}>Send</Text>
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="button" onPress={() => onInstall(r.path)} style={styles.chip}>
                <Text style={styles.chipText}>{st === "installed" ? "Reinstall" : st === "update" ? "Update" : "Install"}</Text>
              </Pressable>
            </View>
          );
        })}
      </ScrollView>
    </>
  );
}

export { LARGE_BYTES, categoryLabel };

const styles = themedStyles(StyleSheet.create({
  tiles: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
  tile: { alignItems: "center", flex: 1, gap: 4 },
  circle: { alignItems: "center", borderRadius: 999, height: 58, justifyContent: "center", width: 58 },
  tileLabel: { color: "#1F1D1B", fontSize: 12, textAlign: "center" },
  folderGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  folderTile: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 12, flexDirection: "row", gap: 8, padding: 12, width: "48.5%" },
  tileLabelLeft: { color: "#1F1D1B", fontSize: 13 },
  allFolders: { alignItems: "center", alignSelf: "flex-start", flexDirection: "row", marginTop: 6, paddingVertical: 6 },
  allFoldersText: { color: "#A31621", fontSize: 13, fontWeight: "600" },
  tileCount: { color: "#A19D96", fontSize: 11 },
  group: { backgroundColor: "#F9F8F5", borderRadius: 16, gap: 4, marginTop: 14, padding: 14 },
  line: { alignItems: "center", flexDirection: "row", gap: 12, minHeight: 46 },
  lineText: { color: "#1F1D1B", flex: 1, fontSize: 15 },
  sep: { backgroundColor: "#E7E4DE", height: StyleSheet.hairlineWidth },
  big: { color: "#1F1D1B", fontFamily: "serif", fontSize: 22 },
  big2: { color: "#1F1D1B", fontFamily: "serif", fontSize: 18, marginTop: 4 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18 },
  fine: { color: "#A19D96", fontSize: 11, lineHeight: 16, marginTop: 6 },
  section: { color: "#77736D", fontSize: 13, fontWeight: "700", marginLeft: 6, marginTop: 18 },
  track: { backgroundColor: "#E6E1F0", borderRadius: 999, height: 14, marginTop: 8, overflow: "hidden" },
  fill: { backgroundColor: "#A31621", borderRadius: 999, height: 14 },
  bar: { backgroundColor: "#F0EEE9", borderRadius: 999, flexDirection: "row", height: 16, marginVertical: 10, overflow: "hidden" },
  statRow: { alignItems: "center", flexDirection: "row", gap: 12, minHeight: 40 },
  dot: { borderRadius: 999, height: 12, width: 12 },
  pair: { flexDirection: "row", gap: 12 },
  half: { flex: 1 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginVertical: 8 },
  chip: { backgroundColor: "#F9F8F5", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipOn: { backgroundColor: "#A31621" },
  chipText: { color: "#1F1D1B", fontSize: 12, fontWeight: "600" },
  chipTextOn: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  dupGroup: { backgroundColor: "#F9F8F5", borderRadius: 16, marginTop: 10, padding: 12 },
  dupRow: { alignItems: "center", flexDirection: "row", gap: 12, minHeight: 46 },
}));
