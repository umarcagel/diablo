import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Press as Pressable } from "@/components/press";
import { LOOK } from "@/constants/look";
import { askUnlock } from "@/lib/app-lock";
import { lockMessage } from "@/shared/app-lock";

/** Covers the whole app until the phone's fingerprint, face or PIN says yes. */
export function LockScreen({ onOpen }: { onOpen: () => void }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const ask = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    const r = await askUnlock();
    setBusy(false);
    if (r === "ok" || r === "none") return onOpen(); // no phone lock set: never trap the person outside
    setMsg(lockMessage(r));
  }, [busy, onOpen]);
  useEffect(() => {
    void ask();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <View style={styles.cover} accessibilityViewIsModal>
      <MaterialIcons name="lock-outline" size={40} color={LOOK.ink} />
      <Text style={styles.title}>Diablo is locked</Text>
      {msg ? <Text style={styles.msg}>{msg}</Text> : null}
      <Pressable android_disableSound accessibilityRole="button" onPress={() => void ask()} style={styles.btn}>
        <Text style={styles.btnText}>Unlock</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { alignItems: "center", backgroundColor: LOOK.bg, bottom: 0, gap: 16, justifyContent: "center", left: 0, position: "absolute", right: 0, top: 0, zIndex: 999 },
  title: { color: LOOK.ink, fontSize: 20, fontWeight: "600" },
  msg: { color: LOOK.muted, fontSize: 15, paddingHorizontal: 36, textAlign: "center" },
  btn: { backgroundColor: LOOK.ink, borderRadius: 999, paddingHorizontal: 28, paddingVertical: 14 },
  btnText: { color: LOOK.card, fontSize: 16, fontWeight: "600" },
});
