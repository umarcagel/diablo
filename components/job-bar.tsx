import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Press as Pressable } from "@/components/press";
import { LOOK } from "@/constants/look";
import { percent, progressLine, type JobStatus } from "@/shared/file-jobs";

/** A progress bar with a Cancel button, shown while a copy, move or zip runs in the background. */
export function JobBar({ status, onCancel, cancelling }: { status: JobStatus | null; onCancel: () => void; cancelling: boolean }) {
  const pct = status ? percent(status) : 0;
  return (
    <View style={styles.box}>
      <Text numberOfLines={1} style={styles.text}>{cancelling ? "Stopping…" : status ? progressLine(status) : "Starting…"}</Text>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.max(pct, status && status.total === 0 ? 4 : pct)}%` }]} />
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Cancel" disabled={cancelling} onPress={onCancel} style={styles.cancel}>
        <Text style={styles.cancelText}>Cancel</Text>
      </Pressable>
    </View>
  );
}

/** A short bar after a change: what happened, and one tap to undo it. It goes away by itself. */
export function UndoBar({ text, onUndo, onClose }: { text: string; onUndo: () => void; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 9000);
    return () => clearTimeout(t);
  }, [text, onClose]);
  return (
    <View style={styles.undo}>
      <Text numberOfLines={2} style={styles.undoText}>{text}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Undo" onPress={onUndo} style={styles.undoBtn}>
        <Text style={styles.undoBtnText}>Undo</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: LOOK.bg, borderRadius: 16, gap: 8, marginTop: 8, padding: 12 },
  text: { color: LOOK.ink, fontSize: 13, fontWeight: "600" },
  track: { backgroundColor: LOOK.line, borderRadius: 999, height: 8, overflow: "hidden" },
  fill: { backgroundColor: LOOK.accent, borderRadius: 999, height: 8 },
  cancel: { alignSelf: "flex-end", backgroundColor: LOOK.card, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  cancelText: { color: LOOK.ink, fontSize: 12, fontWeight: "600" },
  undo: { alignItems: "center", backgroundColor: LOOK.ink, borderRadius: 16, flexDirection: "row", gap: 8, marginTop: 6, paddingHorizontal: 12, paddingVertical: 8 },
  undoText: { color: LOOK.card, flex: 1, fontSize: 13 },
  undoBtn: { backgroundColor: LOOK.card, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  undoBtnText: { color: LOOK.accent, fontSize: 13, fontWeight: "700" },
});
