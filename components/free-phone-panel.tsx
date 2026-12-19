import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { BackHandler, Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { ScreenFade } from "@/components/screen-fade";
import { SCREEN_PANEL } from "@/constants/screen";
import { appAlert } from "@/lib/app-alert";
import { bringBack, forget, loadGone, loadKeep, loadMinMb, look, purgeExpired, remove, saveKeep, saveMinMb, type Look } from "@/lib/free-phone";
import { daysLeft, humanBytes, MIN_MB_STEPS, type Gone, type Offer } from "@/shared/free-phone";

/** Free my phone: remove big videos that the PC has safely copied. Nothing is lost: they wait 7 days in the recycle folder, and a preview stays here. */
export function FreePhonePanel({ onClose }: { onClose: () => void }) {
  const [minMb, setMinMb] = useState(100);
  const [state, setState] = useState<Look | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [gone, setGone] = useState<Gone[]>([]);
  const [keep, setKeep] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");

  const refresh = useCallback(async () => {
    setState(null); setNote("");
    await purgeExpired();
    setGone(await loadGone()); setKeep(await loadKeep()); setMinMb(await loadMinMb());
    setState(await look());
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { onClose(); return true; });
    return () => sub.remove();
  }, [onClose]);

  const offers: Offer[] = state && state.ok ? state.offers : [];
  const total = offers.filter((o) => picked.includes(o.path)).reduce((s, o) => s + o.size, 0);
  const step = async (dir: 1 | -1) => {
    const i = Math.max(0, MIN_MB_STEPS.indexOf(minMb));
    const next = MIN_MB_STEPS[Math.min(MIN_MB_STEPS.length - 1, Math.max(0, i + dir))];
    setMinMb(next); await saveMinMb(next); void refresh();
  };
  const toggleKeep = async (path: string) => {
    const next = keep.includes(path) ? keep.filter((k) => k !== path) : [...keep, path];
    setKeep(next); await saveKeep(next); setPicked((p) => p.filter((x) => x !== path)); void refresh();
  };
  const doRemove = (list: Offer[]) => {
    if (!state || !state.ok || !list.length) return;
    const size = list.reduce((s, o) => s + o.size, 0);
    appAlert(`Remove ${list.length} video${list.length === 1 ? "" : "s"} (${humanBytes(size)}) from this phone?`, `They are safe on ${state.pc.name}. They wait 7 days in the recycle folder, and you can bring them back at any time.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", onPress: async () => {
        setBusy("Removing…");
        const r = await remove(state.pc, list);
        setBusy(""); setPicked([]); setNote(`Removed ${r.done}${r.failed ? `, ${r.failed} could not be removed` : ""}.`);
        void refresh();
      } },
    ]);
  };
  const back = async (g: Gone) => {
    setBusy(`Bringing back ${g.name}… keep Diablo open`);
    const r = await bringBack(g, state && state.ok ? state.pc : null);
    setBusy(""); setNote(r.ok ? `${g.name} is back on your phone.` : (r.error ?? "Could not bring it back."));
    setGone(await loadGone());
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={styles.panel}>
        <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <Text numberOfLines={1} style={styles.title}>Free my phone</Text>
          <View style={{ flex: 1 }} />
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Refresh" onPress={() => void refresh()} style={styles.iconBtn}>
            <MaterialIcons name="refresh" size={22} color="#A31621" />
          </Pressable>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: 36 }}>
          <Text style={styles.hint}>Big videos that your PC has already checked and saved. Nothing is removed unless you choose it, and removed videos wait 7 days in the recycle folder.</Text>
          <View style={styles.card}>
            <Text style={styles.label}>Only videos over {minMb} MB</Text>
            <View style={{ flex: 1 }} />
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Smaller limit" onPress={() => void step(-1)} style={styles.iconBtn}><MaterialIcons name="remove" size={22} color="#A31621" /></Pressable>
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Bigger limit" onPress={() => void step(1)} style={styles.iconBtn}><MaterialIcons name="add" size={22} color="#A31621" /></Pressable>
          </View>
          {busy ? <Text style={styles.note}>{busy}</Text> : null}
          {note ? <Text style={styles.note}>{note}</Text> : null}

          {state === null ? <Text style={styles.hint}>Asking your PC which videos it has saved…</Text> : null}
          {state && !state.ok ? <Text style={styles.problem}>{state.error}</Text> : null}
          {state && state.ok ? (
            offers.length ? (
              <View style={{ gap: 8 }}>
                <View style={styles.sectionRow}>
                  <Text style={styles.section}>Ready to remove ({offers.length})</Text>
                  <View style={{ flex: 1 }} />
                  <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Tick all" onPress={() => setPicked(picked.length === offers.length ? [] : offers.map((o) => o.path))} style={styles.iconBtn}>
                    <MaterialIcons name={picked.length === offers.length ? "check-box" : "check-box-outline-blank"} size={22} color="#A31621" />
                  </Pressable>
                  <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Remove the ticked videos" disabled={!picked.length} onPress={() => doRemove(offers.filter((o) => picked.includes(o.path)))} style={[styles.iconBtn, !picked.length && { opacity: 0.35 }]}>
                    <MaterialIcons name="delete-outline" size={22} color="#A31621" />
                  </Pressable>
                </View>
                {picked.length ? <Text style={styles.hint}>{picked.length} ticked · frees {humanBytes(total)}</Text> : <Text style={styles.hint}>Tick the videos to remove. The lock keeps one on the phone for good.</Text>}
                {offers.map((o) => (
                  <Pressable key={o.path} accessibilityRole="button" onPress={() => setPicked((p) => (p.includes(o.path) ? p.filter((x) => x !== o.path) : [...p, o.path]))} style={styles.row}>
                    <MaterialIcons name={picked.includes(o.path) ? "check-circle" : "radio-button-unchecked"} size={24} color="#A31621" />
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={styles.name}>{o.name}</Text>
                      <Text style={styles.tiny}>{humanBytes(o.size)} · {new Date(o.modified).toLocaleDateString()}</Text>
                    </View>
                    <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Keep on phone" onPress={() => void toggleKeep(o.path)} style={styles.iconBtn}>
                      <MaterialIcons name="lock-outline" size={20} color="#77736D" />
                    </Pressable>
                  </Pressable>
                ))}
              </View>
            ) : (
              <Text style={styles.hint}>Nothing to remove right now. {state.copies} video{state.copies === 1 ? "" : "s"}/photos are saved on the PC, but none is a video over {minMb} MB that is at least 3 days old.</Text>
            )
          ) : null}

          {keep.length ? (
            <View style={{ gap: 8 }}>
              <Text style={styles.section}>Kept on this phone ({keep.length})</Text>
              {keep.map((k) => (
                <View key={k} style={styles.row}>
                  <MaterialIcons name="lock" size={22} color="#77736D" />
                  <Text numberOfLines={1} style={[styles.name, { flex: 1 }]}>{k.split("/").pop()}</Text>
                  <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Stop keeping" onPress={() => void toggleKeep(k)} style={styles.iconBtn}><MaterialIcons name="lock-open" size={20} color="#A31621" /></Pressable>
                </View>
              ))}
            </View>
          ) : null}

          {gone.length ? (
            <View style={{ gap: 8 }}>
              <Text style={styles.section}>Removed from this phone ({gone.length})</Text>
              {gone.map((g) => (
                <View key={g.id} style={styles.row}>
                  {g.thumb ? <Image source={{ uri: g.thumb }} style={styles.thumb} /> : <View style={[styles.thumb, styles.thumbEmpty]}><MaterialIcons name="movie" size={22} color="#A19D96" /></View>}
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={styles.name}>{g.name}</Text>
                    <Text style={styles.tiny}>{humanBytes(g.size)} · {g.purged ? `On your PC (${g.pcName})` : `In the recycle folder, ${daysLeft(g, Date.now())} day${daysLeft(g, Date.now()) === 1 ? "" : "s"} left · also on ${g.pcName}`}</Text>
                  </View>
                  <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Bring it back" onPress={() => void back(g)} style={styles.iconBtn}><MaterialIcons name="cloud-download" size={22} color="#A31621" /></Pressable>
                  <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Forget this preview" onPress={() => void forget(g.id).then(async () => setGone(await loadGone()))} style={styles.iconBtn}><MaterialIcons name="close" size={20} color="#77736D" /></Pressable>
                </View>
              ))}
            </View>
          ) : null}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  title: { color: "#1F1D1B", flexShrink: 1, fontFamily: "serif", fontSize: 20 },
  iconBtn: { alignItems: "center", borderRadius: 12, height: 40, justifyContent: "center", width: 40 },
  hint: { color: "#77736D", fontSize: 13, lineHeight: 19 },
  problem: { backgroundColor: "#F0EEE9", borderRadius: 12, color: "#A31621", fontSize: 13, lineHeight: 19, padding: 12 },
  note: { backgroundColor: "#F0EEE9", borderRadius: 12, color: "#1F1D1B", fontSize: 13, padding: 10 },
  card: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 16, flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 4 },
  label: { color: "#1F1D1B", fontSize: 15 },
  section: { color: "#1F1D1B", fontSize: 15, fontWeight: "700" },
  sectionRow: { alignItems: "center", flexDirection: "row", gap: 8 },
  row: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 12, flexDirection: "row", gap: 12, padding: 12 },
  name: { color: "#1F1D1B", fontSize: 14 },
  tiny: { color: "#77736D", fontSize: 12, marginTop: 2 },
  thumb: { backgroundColor: "#E7E4DE", borderRadius: 8, height: 48, width: 48 },
  thumbEmpty: { alignItems: "center", justifyContent: "center" },
});
