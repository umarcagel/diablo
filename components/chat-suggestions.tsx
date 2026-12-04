import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { AppState, StyleSheet, Text, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { LOOK } from "@/constants/look";
import { acceptSuggestion, dismissSuggestion, loadInbox } from "@/lib/inbox";
import { kv } from "@/lib/storage";
import { dayLabel } from "@/shared/chats";
import type { Suggestion } from "@/shared/inbox";

/** What Diablo noticed (dates, deadlines) as at most two small cards at the top of the chat. */
export function ChatSuggestions() {
  const [items, setItems] = useState<Suggestion[]>([]);
  const load = useCallback(async () => {
    try {
      const all = (await loadInbox(kv)).filter((s) => s.status === "pending");
      all.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      setItems(all.slice(0, 2));
    } catch {
      setItems([]);
    }
  }, []);
  useEffect(() => {
    void load();
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") setTimeout(() => void load(), 1500);
    });
    return () => sub.remove();
  }, [load]);

  if (!items.length) return null;
  return (
    <View style={styles.wrap}>
      {items.map((s) => (
        <View key={s.id} style={styles.card}>
          <View style={styles.top}>
            <MaterialIcons name="lightbulb-outline" size={18} color={LOOK.accent} />
            <Text numberOfLines={2} style={styles.text}>
              {s.snippet.replace(/\s+/g, " ")}
            </Text>
          </View>
          <Text numberOfLines={1} style={styles.why}>
            {dayLabel(`${s.dueDate}T12:00:00`)} · {s.why}
          </Text>
          <View style={styles.buttons}>
            <Pressable accessibilityRole="button" onPress={() => void acceptSuggestion(kv, s.id).then(load)} style={styles.yes}>
              <Text style={styles.yesText}>Add as task</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => void dismissSuggestion(kv, s.id).then(load)} style={styles.no}>
              <Text style={styles.noText}>Not useful</Text>
            </Pressable>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8, marginBottom: 8 },
  card: { backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 16, borderWidth: 1, padding: 12 },
  top: { alignItems: "flex-start", flexDirection: "row", gap: 8 },
  text: { color: LOOK.ink, flex: 1, fontSize: 15, lineHeight: 21 },
  why: { color: LOOK.muted, fontSize: 12, marginTop: 4 },
  buttons: { flexDirection: "row", gap: 8, marginTop: 8 },
  yes: { alignItems: "center", backgroundColor: LOOK.accent, borderRadius: 999, justifyContent: "center", minHeight: 36, paddingHorizontal: 16 },
  yesText: { color: "#FFFFFF", fontSize: 14, fontWeight: "600" },
  no: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, justifyContent: "center", minHeight: 36, paddingHorizontal: 16 },
  noText: { color: LOOK.soft, fontSize: 14 },
});
