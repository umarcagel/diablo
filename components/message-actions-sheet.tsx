import { MaterialIcons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { LOOK } from "@/constants/look";
import { NAV_PAD } from "@/constants/nav";
import { MESSAGE_ACTIONS, plainText, type MessageAction } from "@/shared/message-actions";

export function MessageActionsSheet({ text, pinned = false, onPick, onClose }: { text: string; pinned?: boolean; onPick: (a: MessageAction) => void; onClose: () => void }) {
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
        <Text numberOfLines={2} style={styles.quote}>{plainText(text)}</Text>
        {MESSAGE_ACTIONS.map((a) => (
          <Pressable key={a.id} accessibilityRole="button" onPress={() => onPick(a.id)} style={styles.row}>
            <View style={styles.iconWrap}>
              <MaterialIcons name={a.icon as keyof typeof MaterialIcons.glyphMap} size={20} color={LOOK.accent} />
            </View>
            <Text style={styles.label}>{a.id === "pin" && pinned ? "Unpin" : a.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  panel: { backgroundColor: LOOK.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, bottom: 0, elevation: 14, left: 0, paddingBottom: NAV_PAD, paddingHorizontal: 20, paddingTop: 20, position: "absolute", right: 0 },
  quote: { color: LOOK.muted, fontFamily: LOOK.serif, fontSize: 15, lineHeight: 22, marginBottom: 8 },
  row: { alignItems: "center", flexDirection: "row", gap: 12, minHeight: 52 },
  iconWrap: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, height: 40, justifyContent: "center", width: 40 },
  label: { color: LOOK.ink, fontSize: 16 },
});
