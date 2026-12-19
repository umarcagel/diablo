import { MaterialIcons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { ScreenFade } from "@/components/screen-fade";
import { SCREEN_PANEL } from "@/constants/screen";
import { callAsync } from "@/lib/files-api";

/**
 * A one-time private screen: type your full name and a secret password, and it makes a sealed block of scrambled text.
 * The password and name are never saved or sent anywhere; only the sealed block is shown, and it is safe to share.
 */
export function CreatorSealPanel({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [blob, setBlob] = useState("");
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { onClose(); return true; });
    return () => sub.remove();
  }, [onClose]);

  const seal = async () => {
    setNote(""); setBlob("");
    if (pw !== pw2) { setNote("The two passwords are not the same."); return; }
    setBusy(true);
    const made = await callAsync("creatorSeal", pw, name, "");
    const b = (made.data as { blob?: string } | undefined)?.blob;
    if (!made.ok || !b) { setBusy(false); setNote(made.error ?? "Could not seal that. Use a password of at least 12 characters and your full name."); return; }
    // Check it opens again with the same words, so a typing slip is caught now.
    const back = await callAsync("creatorOpen", pw, name, b);
    setBusy(false);
    if (!back.ok) { setNote("The check failed. Please try again."); return; }
    setBlob(b); setPw(""); setPw2("");
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={styles.panel}>
        <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <Text numberOfLines={1} style={styles.title}>The sealing room</Text>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 36 }}>
          <Text style={styles.hint}>Type your full name and a secret password of your own, a long phrase only you know. Nothing you type here is saved or sent. You get a sealed block of scrambled text that is safe to share.</Text>
          <TextInput accessibilityLabel="Your full name" autoCapitalize="words" autoCorrect={false} onChangeText={setName} placeholder="Your full name" placeholderTextColor="#A19D96" style={styles.input} value={name} />
          <TextInput accessibilityLabel="Secret password" autoCapitalize="none" autoCorrect={false} onChangeText={setPw} placeholder="Secret password (12 or more characters)" placeholderTextColor="#A19D96" secureTextEntry style={styles.input} value={pw} />
          <TextInput accessibilityLabel="Secret password again" autoCapitalize="none" autoCorrect={false} onChangeText={setPw2} placeholder="Secret password again" placeholderTextColor="#A19D96" secureTextEntry style={styles.input} value={pw2} />
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Seal" disabled={busy} onPress={() => void seal()} style={[styles.go, busy && { opacity: 0.5 }]}>
            <MaterialIcons name="lock" size={22} color="#F9F8F5" />
          </Pressable>
          {busy ? <Text style={styles.note}>Sealing… this takes a few seconds.</Text> : null}
          {note ? <Text style={styles.problem}>{note}</Text> : null}
          {blob ? (
            <View style={styles.card}>
              <Text style={styles.label}>Your sealed block</Text>
              <Text selectable style={styles.block}>{blob}</Text>
              <Text style={styles.hint}>Press and hold the block, choose Copy, and send it to Claude. Your password and name are not in it.</Text>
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
  hint: { color: "#77736D", fontSize: 13, lineHeight: 19 },
  problem: { backgroundColor: "#F0EEE9", borderRadius: 12, color: "#A31621", fontSize: 13, lineHeight: 19, padding: 12 },
  note: { backgroundColor: "#F0EEE9", borderRadius: 12, color: "#1F1D1B", fontSize: 13, padding: 10 },
  input: { backgroundColor: "#F0EEE9", borderRadius: 12, color: "#1F1D1B", fontSize: 15, paddingHorizontal: 12, paddingVertical: 12 },
  go: { alignItems: "center", alignSelf: "flex-start", backgroundColor: "#A31621", borderRadius: 12, height: 44, justifyContent: "center", width: 44 },
  card: { backgroundColor: "#F0EEE9", borderRadius: 16, gap: 8, padding: 12 },
  label: { color: "#1F1D1B", fontSize: 15 },
  block: { color: "#1F1D1B", fontFamily: "monospace", fontSize: 12, lineHeight: 18 },
});
