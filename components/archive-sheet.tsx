import { MaterialIcons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import { FlatList, Modal, StyleSheet, Text, View } from "react-native";
import { Press as Pressable } from "@/components/press";
import { NAV_PAD } from "@/constants/nav";
import { LOOK } from "@/constants/look";
import { archiveEntries } from "@/lib/files-api";
import { childrenOf, parentPrefix, rowHint, selectionTotals, type ArchiveEntry, type ArchiveRow } from "@/shared/archive-view";
import { formatBytes } from "@/shared/phone-format";

/** Looks inside a zip, 7z or rar like a folder, and takes out only what you pick (or everything). */
export function ArchiveSheet({
  path,
  name,
  password,
  onNeedPassword,
  onExtract,
  onClose,
}: {
  path: string;
  name: string;
  password: string;
  onNeedPassword: (wrong: boolean) => void;
  onExtract: (names: string[]) => void;
  onClose: () => void;
}) {
  const [entries, setEntries] = useState<ArchiveEntry[] | null>(null);
  const [error, setError] = useState("");
  const [prefix, setPrefix] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    void archiveEntries(path, password).then((r) => {
      if (!live) return;
      if (r.ok) setEntries(r.entries);
      else if (r.error === "password_needed" || r.error === "wrong_password") onNeedPassword(r.error === "wrong_password");
      else setError(r.error);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, password]);

  const rows = useMemo(() => (entries ? childrenOf(entries, prefix) : []), [entries, prefix]);
  const totals = useMemo(() => (entries ? selectionTotals(entries, chosen) : { files: 0, bytes: 0 }), [entries, chosen]);
  const toggle = (r: ArchiveRow) => setChosen((c) => (c.includes(r.path) ? c.filter((x) => x !== r.path) : [...c, r.path]));
  const back = () => (prefix ? setPrefix(parentPrefix(prefix)) : onClose());

  return (
    <Modal visible animationType="slide" onRequestClose={back}>
      <View style={[styles.full, { paddingBottom: NAV_PAD }]}>
        <View style={styles.head}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} style={styles.round}>
            <MaterialIcons name="arrow-back" size={22} color={LOOK.ink} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={styles.title}>{prefix ? prefix.split("/").pop() : name}</Text>
            <Text numberOfLines={1} style={styles.hint}>{prefix ? `${name} / ${prefix}` : entries ? `${entries.filter((e) => !e.dir).length} files inside` : "Reading…"}</Text>
          </View>
        </View>
        {error ? <Text style={[styles.hint, { marginTop: 24, textAlign: "center" }]}>{error}</Text> : null}
        <FlatList
          data={rows}
          keyExtractor={(r) => r.path}
          ListEmptyComponent={entries && !error ? <Text style={[styles.hint, { marginTop: 24, textAlign: "center" }]}>This folder is empty.</Text> : null}
          renderItem={({ item: r }) => {
            const on = chosen.includes(r.path);
            return (
              <Pressable accessibilityRole="button" onPress={() => (r.dir ? setPrefix(r.path) : toggle(r))} onLongPress={() => toggle(r)} style={[styles.row, on && styles.rowOn]}>
                <MaterialIcons name={r.dir ? "folder" : "insert-drive-file"} size={26} color={r.dir ? LOOK.folder : LOOK.folderDark} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={styles.name}>{r.name}</Text>
                  <Text numberOfLines={1} style={styles.hint}>{rowHint(r)}</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={on ? "Unselect" : "Select"} onPress={() => toggle(r)} hitSlop={10}>
                  <MaterialIcons name={on ? "check-circle" : "radio-button-unchecked"} size={24} color={on ? LOOK.accent : LOOK.faint} />
                </Pressable>
              </Pressable>
            );
          }}
        />
        {entries ? (
          <View style={styles.bar}>
            <Text numberOfLines={1} style={styles.barText}>{chosen.length ? `${totals.files} file${totals.files === 1 ? "" : "s"} · ${formatBytes(totals.bytes)}` : "Tap a file to pick it. Long-press a folder to pick it."}</Text>
            <Pressable accessibilityRole="button" onPress={() => onExtract(chosen)} disabled={!chosen.length} style={[styles.primary, !chosen.length && { opacity: 0.4 }]}>
              <Text style={styles.primaryText}>Unzip picked</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => onExtract([])} style={styles.chip}>
              <Text style={styles.chipText}>All</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  full: { backgroundColor: LOOK.bg, flex: 1, paddingHorizontal: 16, paddingTop: 36 },
  head: { alignItems: "center", flexDirection: "row", gap: 12, marginBottom: 8 },
  round: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  title: { color: LOOK.ink, fontFamily: "serif", fontSize: 20 },
  hint: { color: LOOK.muted, fontSize: 12 },
  row: { alignItems: "center", borderRadius: 12, flexDirection: "row", gap: 12, minHeight: 52, paddingHorizontal: 8, paddingVertical: 6 },
  rowOn: { backgroundColor: LOOK.chip },
  name: { color: LOOK.ink, fontSize: 15 },
  bar: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 16, flexDirection: "row", gap: 8, marginTop: 8, paddingHorizontal: 12, paddingVertical: 8 },
  barText: { color: LOOK.ink, flex: 1, fontSize: 13 },
  primary: { backgroundColor: LOOK.accent, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  primaryText: { color: LOOK.card, fontSize: 13, fontWeight: "700" },
  chip: { backgroundColor: LOOK.card, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { color: LOOK.ink, fontSize: 13, fontWeight: "600" },
});
