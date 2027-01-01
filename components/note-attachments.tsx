import { MaterialIcons } from "@expo/vector-icons";
import { appAlert } from "@/lib/app-alert";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { Image } from "expo-image";
import { useState } from "react";
import { Modal, StyleSheet, Text, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { DocViewer } from "@/components/doc-viewer";
import { SketchView } from "@/components/note-sketch";
import { LOOK } from "@/constants/look";
import { openAttachment, saveAttachmentToPhone } from "@/lib/note-attachments";
import { logActivity } from "@/lib/activity";
import { viewableName } from "@/shared/docs";
import { fmtSize, fmtTime, type NoteAtt } from "@/shared/note-attachments";

function AudioRow({ a, onRemove, onTranscribe }: { a: NoteAtt; onRemove: () => void; onTranscribe: () => void }) {
  const player = useAudioPlayer({ uri: a.uri });
  const st = useAudioPlayerStatus(player);
  return (
    <View style={styles.card}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={st.playing ? "Pause" : "Play voice note"} onPress={() => (st.playing ? player.pause() : player.play())} style={styles.play}>
        <MaterialIcons name={st.playing ? "pause" : "play-arrow"} size={24} color={LOOK.card} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Text style={styles.name} numberOfLines={1}>{a.name}</Text>
        <Text style={styles.meta}>{a.ms ? fmtTime(a.ms) : fmtSize(a.size)}</Text>
      </View>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Write it out as text" onPress={onTranscribe} style={styles.x}>
        <MaterialIcons name="notes" size={20} color={LOOK.accent} />
      </Pressable>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Remove" onPress={onRemove} style={styles.x}>
        <MaterialIcons name="close" size={20} color={LOOK.muted} />
      </Pressable>
    </View>
  );
}

/** Everything attached to a note: pictures, sketches, files and voice notes. */
export function NoteAttachments({ items, width, noteTitle = "", onRemove, onDraw, onTranscribe }: { items: NoteAtt[]; noteTitle?: string; width: number; onRemove: (a: NoteAtt) => void; onDraw: (a: NoteAtt) => void; onTranscribe: (a: NoteAtt) => void }) {
  const [big, setBig] = useState<NoteAtt | null>(null);
  const [doc, setDoc] = useState<{ path: string; name: string; att: NoteAtt } | null>(null);
  if (!items.length) return null;
  /** PDF, Word, Excel and PowerPoint open inside Diablo; anything else goes to another app, with a clear reason if nothing can open it. */
  const openFile = (a: NoteAtt) => {
    const name = viewableName(a.name, a.mime);
    if (name && a.uri) {
      let path = a.uri.replace(/^file:\/\//, "");
      try { path = decodeURI(path); } catch { /* keep as is */ }
      setDoc({ path, name, att: a });
      return;
    }
    if (!openAttachment(a)) {
      void logActivity({ tool: "note-attachment", cat: "other", summary: `A note attachment (${a.kind}) could not be opened: no app on this phone handles it` });
      appAlert("Cannot open this file", "Diablo cannot show this kind of file, and no other app on this phone can open it. Hold it and choose “Save to phone” to keep a copy in Downloads.");
    }
  };
  const save = (a: NoteAtt) => {
    void saveAttachmentToPhone(a, noteTitle, items.filter((x) => x.kind !== "sketch").indexOf(a)).then((r) => appAlert(r.ok ? "Saved to your phone" : "Could not save", r.ok ? `${r.path}\n\nYou can find it in Files.` : r.error));
  };
  const ask = (a: NoteAtt) =>
    appAlert(a.name, undefined, [
      { text: "Cancel", style: "cancel" },
      ...(a.kind === "sketch" ? [] : [{ text: "Save to phone", onPress: () => save(a) }]),
      { text: "Remove", style: "destructive" as const, onPress: () => onRemove(a) },
    ]);
  return (
    <View style={{ gap: 8, marginTop: 16 }}>
      <Text style={styles.head}>ATTACHMENTS</Text>
      {items.map((a) => {
        if (a.kind === "audio") return <AudioRow key={a.id} a={a} onRemove={() => ask(a)} onTranscribe={() => onTranscribe(a)} />;
        if (a.kind === "sketch" && a.sketch) {
          return (
            <Pressable key={a.id} android_disableSound accessibilityRole="button" accessibilityLabel="Sketch, hold to remove" onLongPress={() => ask(a)} onPress={() => setBig(a)}>
              <SketchView sketch={a.sketch} width={Math.min(width, 280)} />
            </Pressable>
          );
        }
        if (a.kind === "image" || a.kind === "scan") {
          return (
            <Pressable key={a.id} android_disableSound accessibilityRole="button" accessibilityLabel={`${a.name}, hold to remove`} onLongPress={() => ask(a)} onPress={() => setBig(a)}>
              <Image source={{ uri: a.uri }} style={{ width: Math.min(width, 280), height: 200, borderRadius: 8 }} contentFit="cover" />
            </Pressable>
          );
        }
        return (
          <Pressable key={a.id} android_disableSound accessibilityRole="button" onPress={() => openFile(a)} onLongPress={() => ask(a)} style={styles.card}>
            <MaterialIcons name={a.kind === "pdf" ? "picture-as-pdf" : "insert-drive-file"} size={28} color={LOOK.accent} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name} numberOfLines={1}>{a.name}</Text>
              <Text style={styles.meta}>{fmtSize(a.size)} · hold for options</Text>
            </View>
          </Pressable>
        );
      })}
      {doc ? <DocViewer path={doc.path} name={doc.name} onClose={() => setDoc(null)} onOther={() => { if (!openAttachment(doc.att)) appAlert("Cannot open", "No other app on this phone can open that file."); }} /> : null}
      <Modal visible={!!big} animationType="fade" onRequestClose={() => setBig(null)}>
        <View style={styles.viewer}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close picture" onPress={() => setBig(null)} style={StyleSheet.absoluteFill}>
            {big?.sketch ? (
              <View style={styles.center}>
                <SketchView sketch={big.sketch} width={width} />
              </View>
            ) : big ? (
              <Image source={{ uri: big.uri }} style={StyleSheet.absoluteFill} contentFit="contain" />
            ) : null}
          </Pressable>
          {big && big.kind !== "sketch" ? (
            <Pressable android_disableSound accessibilityRole="button" onPress={() => (setBig(null), onDraw(big))} style={styles.draw}>
              <MaterialIcons name="edit" size={20} color={LOOK.card} />
              <Text style={styles.drawText}>Draw on it</Text>
            </Pressable>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { color: LOOK.muted, fontSize: 13, fontWeight: "600", letterSpacing: 1 },
  card: { alignItems: "center", backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 12, borderWidth: 1, flexDirection: "row", gap: 12, minHeight: 56, padding: 12 },
  play: { alignItems: "center", backgroundColor: LOOK.accent, borderRadius: 999, height: 40, justifyContent: "center", width: 40 },
  name: { color: LOOK.ink, fontSize: 15 },
  meta: { color: LOOK.muted, fontSize: 12 },
  x: { alignItems: "center", height: 44, justifyContent: "center", width: 44 },
  viewer: { backgroundColor: LOOK.ink, flex: 1 },
  center: { alignItems: "center", flex: 1, justifyContent: "center" },
  draw: { alignItems: "center", alignSelf: "center", backgroundColor: LOOK.accent, borderRadius: 999, bottom: 48, flexDirection: "row", gap: 8, minHeight: 44, paddingHorizontal: 16, position: "absolute" },
  drawText: { color: LOOK.card, fontSize: 15, fontWeight: "600" },
});
