import { MaterialIcons } from "@expo/vector-icons";
import { useRef, useState } from "react";
import { Alert, FlatList, Image, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";

import { cleanPictureCache, makePdf, openPdf, pickPictures, sharePdf, stopPdf, type MadePdf } from "@/lib/pdf-maker";
import { addPictures, MAX_PICTURES, movePicture, pdfName, progressText, removePicture, resultText, type Picture } from "@/shared/pdf-maker";

export function PdfMakerPanel({ onClose, initial }: { onClose: () => void; initial?: Picture[] }) {
  const { height } = useWindowDimensions();
  const [list, setList] = useState<Picture[]>(() => (initial ? addPictures([], initial).list : []));
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [done, setDone] = useState<MadePdf | null>(null);
  const listRef = useRef<Picture[]>([]);
  listRef.current = list;

  const add = async () => {
    try {
      const fresh = await pickPictures(MAX_PICTURES - list.length);
      if (!fresh.length) return;
      const r = addPictures(listRef.current, fresh);
      setList(r.list);
      if (r.left) Alert.alert("Limit reached", `${r.left} picture${r.left === 1 ? " was" : "s were"} left out. One PDF holds up to ${MAX_PICTURES}.`);
    } catch (e) {
      Alert.alert("Couldn't open the gallery", e instanceof Error ? e.message : "Something went wrong.");
    }
  };

  const make = async () => {
    if (!list.length || busy) return;
    setBusy(true);
    setProgress(progressText(0, list.length));
    try {
      const r = await makePdf(list, pdfName(name), (d, t) => setProgress(progressText(d, t)));
      setDone(r);
      void cleanPictureCache(list);
    } catch (e) {
      Alert.alert("The PDF wasn't made", e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    if (busy) {
      stopPdf();
      return;
    }
    if (!done) void cleanPictureCache(list);
    onClose();
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={styles.backdrop} />
      <View style={[styles.panel, { height: Math.round(height * 0.9) }]}>
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>PICTURES TO PDF</Text>
            <Text style={styles.title}>{done ? "Done" : list.length ? `${list.length} picture${list.length === 1 ? "" : "s"}` : "Choose pictures"}</Text>
          </View>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={busy ? "Stop" : "Close"} onPress={close} style={styles.close}>
            <MaterialIcons name={busy ? "stop" : "close"} size={22} color="#B3202A" />
          </Pressable>
        </View>

        {done ? (
          <View style={styles.doneBox}>
            <Text style={styles.doneText}>{resultText(done)}</Text>
            <View style={styles.row}>
              <Pressable android_disableSound accessibilityRole="button" onPress={() => !openPdf(done.uri) && Alert.alert("Couldn't open it", "Find it in the Files app under Downloads > Diablo PDFs.")} style={styles.chipOn}>
                <Text style={styles.chipOnText}>Open</Text>
              </Pressable>
              <Pressable android_disableSound accessibilityRole="button" onPress={() => !sharePdf(done.uri, "PDF from Diablo") && Alert.alert("Couldn't share it", "Find it in the Files app under Downloads > Diablo PDFs.")} style={styles.chip}>
                <Text style={styles.chipText}>Share</Text>
              </Pressable>
              <Pressable android_disableSound accessibilityRole="button" onPress={onClose} style={styles.chip}>
                <Text style={styles.chipText}>Close</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            {list.length === 0 ? (
              <View style={styles.empty}>
                <Text style={styles.hint}>Tick as many pictures as you like (up to {MAX_PICTURES}). They become one PDF, one picture per page, in the order shown. Nothing is sent anywhere.</Text>
              </View>
            ) : (
              <FlatList
                data={list}
                keyExtractor={(p) => p.uri}
                style={{ flex: 1 }}
                initialNumToRender={12}
                windowSize={7}
                renderItem={({ item, index }) => (
                  <View style={styles.item}>
                    <Text style={styles.num}>{index + 1}</Text>
                    <Image source={{ uri: item.uri }} style={styles.thumb} resizeMode="cover" />
                    <Text style={styles.itemName} numberOfLines={1}>{item.name}</Text>
                    <Pressable android_disableSound disabled={busy} accessibilityRole="button" accessibilityLabel="Move up" onPress={() => setList((l) => movePicture(l, index, index - 1))} style={styles.icon}>
                      <MaterialIcons name="keyboard-arrow-up" size={24} color="#7A6568" />
                    </Pressable>
                    <Pressable android_disableSound disabled={busy} accessibilityRole="button" accessibilityLabel="Move down" onPress={() => setList((l) => movePicture(l, index, index + 1))} style={styles.icon}>
                      <MaterialIcons name="keyboard-arrow-down" size={24} color="#7A6568" />
                    </Pressable>
                    <Pressable android_disableSound disabled={busy} accessibilityRole="button" accessibilityLabel="Remove" onPress={() => setList((l) => removePicture(l, index))} style={styles.icon}>
                      <MaterialIcons name="close" size={20} color="#B3202A" />
                    </Pressable>
                  </View>
                )}
              />
            )}
            <View style={styles.footer}>
              <Pressable android_disableSound disabled={busy} accessibilityRole="button" onPress={() => void add()} style={styles.chip}>
                <Text style={styles.chipText}>{list.length ? "Add more pictures" : "Choose pictures"}</Text>
              </Pressable>
              {list.length ? (
                <>
                  <TextInput value={name} onChangeText={setName} editable={!busy} placeholder="Name for the PDF (optional)" placeholderTextColor="#A8979A" style={styles.input} maxLength={60} />
                  <Pressable android_disableSound disabled={busy} accessibilityRole="button" onPress={() => void make()} style={[styles.chipOn, busy && { opacity: 0.6 }]}>
                    <Text style={styles.chipOnText}>{busy ? progress : `Make PDF from ${list.length}`}</Text>
                  </Pressable>
                </>
              ) : null}
            </View>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 28, borderTopRightRadius: 28, bottom: 0, elevation: 14, left: 0, padding: 20, paddingBottom: 24, position: "absolute", right: 0 },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 10 },
  eyebrow: { color: "#9B1C26", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 26, marginTop: 2 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  hint: { color: "#7A6568", fontSize: 14, lineHeight: 21 },
  empty: { flex: 1, paddingTop: 8 },
  item: { alignItems: "center", flexDirection: "row", gap: 8, paddingVertical: 6 },
  num: { color: "#7A6568", fontSize: 12, textAlign: "right", width: 26 },
  thumb: { backgroundColor: "#F3E4E4", borderRadius: 8, height: 48, width: 48 },
  itemName: { color: "#2E1A1C", flex: 1, fontSize: 13 },
  icon: { alignItems: "center", height: 36, justifyContent: "center", width: 32 },
  footer: { gap: 10, paddingTop: 10 },
  input: { backgroundColor: "#FBF7F7", borderRadius: 14, color: "#2E1A1C", fontSize: 15, paddingHorizontal: 14, paddingVertical: 10 },
  row: { alignItems: "center", flexDirection: "row", gap: 8, marginTop: 12 },
  chip: { alignItems: "center", backgroundColor: "#F3E4E4", borderRadius: 999, paddingHorizontal: 16, paddingVertical: 12 },
  chipText: { color: "#2E1A1C", fontSize: 14, fontWeight: "600" },
  chipOn: { alignItems: "center", backgroundColor: "#9B1C26", borderRadius: 999, paddingHorizontal: 16, paddingVertical: 12 },
  chipOnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "600" },
  doneBox: { backgroundColor: "#FBF7F7", borderRadius: 16, padding: 16 },
  doneText: { color: "#2E1A1C", fontSize: 15, lineHeight: 22 },
});
