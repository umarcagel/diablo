import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { Alert, BackHandler, FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { LOOK } from "@/constants/look";
import { SCREEN_PANEL } from "@/constants/screen";
import { deleteChat, listChats, renameChat, saveChat, searchChats, takeChat } from "@/lib/chats";
import type { StoredMessage } from "@/shared/backup";
import { dayLabel, worthSaving, type ChatMeta } from "@/shared/chats";

type Props = {
  /** The chat on screen right now. It is filed away before another one opens. */
  current: StoredMessage[];
  /** Diablo is still answering: switching now would put the answer in the wrong chat. */
  busy: boolean;
  /** Replace the live chat. */
  onSwitch: (messages: StoredMessage[]) => void;
  onClose: () => void;
};

export function ChatsPanel({ current, busy, onSwitch, onClose }: Props) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<ChatMeta[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [working, setWorking] = useState(false);

  const refresh = useCallback(async () => setItems(await searchChats(q)), [q]);
  useEffect(() => {
    const t = setTimeout(() => void refresh(), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [refresh, q]);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  const guard = () => {
    if (!busy) return false;
    Alert.alert("One moment", "Diablo is still answering. Wait until it finishes, then switch chats.");
    return true;
  };

  const startNew = async () => {
    if (guard() || working) return;
    if (!worthSaving(current)) {
      onClose();
      return;
    }
    setWorking(true);
    try {
      await saveChat(current);
      onSwitch([]);
      onClose();
    } catch {
      Alert.alert("That did not work.", "Your chat was not changed.");
    } finally {
      setWorking(false);
    }
  };

  const open = async (id: string) => {
    if (guard() || working) return;
    setWorking(true);
    try {
      // File the chat on screen first, so nothing is ever lost; only then take the other one out.
      await saveChat(current);
      const messages = await takeChat(id);
      if (!messages) {
        Alert.alert("That did not work.", "That chat could not be read.");
        await refresh();
        return;
      }
      onSwitch(messages);
      onClose();
    } catch {
      Alert.alert("That did not work.", "Your chat was not changed.");
    } finally {
      setWorking(false);
    }
  };

  const remove = (c: ChatMeta) =>
    Alert.alert("Delete?", `“${c.title}” will be removed from this phone.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void deleteChat(c.id).then(refresh) },
    ]);

  const saveName = async (id: string) => {
    await renameChat(id, name);
    setRenaming(null);
    await refresh();
  };

  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.backBtn}>
          <MaterialIcons name="arrow-back" size={26} color={LOOK.accent} />
        </Pressable>
        <Text style={styles.title}>Chats</Text>
      </View>

      <Pressable accessibilityRole="button" onPress={() => void startNew()} style={styles.newBtn}>
        <MaterialIcons name="add" size={22} color="#FFFFFF" />
        <Text style={styles.newText}>New chat</Text>
      </Pressable>

      <View style={styles.box}>
        <MaterialIcons name="search" size={20} color={LOOK.muted} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search your chats"
          placeholderTextColor={LOOK.faint}
          style={styles.input}
        />
        {q ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setQ("")}>
            <MaterialIcons name="close" size={20} color={LOOK.muted} />
          </Pressable>
        ) : null}
      </View>

      <FlatList
        data={items}
        keyExtractor={(c) => c.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 24 }}
        ListHeaderComponent={
          worthSaving(current) && !q ? (
            <View style={styles.nowCard}>
              <Text style={styles.nowLabel}>Open now</Text>
              <Text style={styles.nowText} numberOfLines={1}>{current.find((m) => m.role === "user")?.text.split("\n")[0] ?? "Chat"}</Text>
            </View>
          ) : null
        }
        ListEmptyComponent={
          <Text style={styles.empty}>
            {q ? "No chat has those words." : "No saved chats yet. Tap New chat and the one you have now is kept here, so you can come back to it."}
          </Text>
        }
        renderItem={({ item: c }) => (
          <View style={styles.row}>
            <Pressable accessibilityRole="button" onPress={() => void open(c.id)} style={styles.rowMain}>
              <Text style={styles.rowTitle} numberOfLines={1}>{c.title}</Text>
              {c.preview ? <Text style={styles.rowPreview} numberOfLines={2}>{c.preview}</Text> : null}
              <Text style={styles.rowMeta}>{dayLabel(c.updatedAt)} · {c.count} messages</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Options for ${c.title}`}
              hitSlop={8}
              onPress={() => setOpenId(openId === c.id ? null : c.id)}
              style={styles.more}
            >
              <MaterialIcons name="more-vert" size={22} color={LOOK.muted} />
            </Pressable>
            {openId === c.id ? (
              <View style={styles.actions}>
                {renaming === c.id ? (
                  <View style={styles.renameRow}>
                    <TextInput autoFocus value={name} onChangeText={setName} placeholder="Chat name" placeholderTextColor={LOOK.faint} onSubmitEditing={() => void saveName(c.id)} style={styles.renameInput} />
                    <Pressable accessibilityRole="button" onPress={() => void saveName(c.id)} style={styles.smallBtn}>
                      <Text style={styles.smallBtnText}>Save</Text>
                    </Pressable>
                  </View>
                ) : (
                  <>
                    <Pressable accessibilityRole="button" onPress={() => { setName(c.title); setRenaming(c.id); }} style={styles.action}>
                      <MaterialIcons name="edit" size={18} color={LOOK.soft} />
                      <Text style={styles.actionText}>Rename</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" onPress={() => remove(c)} style={styles.action}>
                      <MaterialIcons name="delete-outline" size={18} color={LOOK.danger} />
                      <Text style={[styles.actionText, { color: LOOK.danger }]}>Delete</Text>
                    </Pressable>
                  </>
                )}
              </View>
            ) : null}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  title: { color: LOOK.ink, fontFamily: LOOK.serif, fontSize: 24 },
  newBtn: { alignItems: "center", alignSelf: "stretch", backgroundColor: LOOK.accent, borderRadius: 16, flexDirection: "row", gap: 8, justifyContent: "center", minHeight: 48 },
  newText: { color: "#FFFFFF", fontSize: 16, fontWeight: "600" },
  box: { alignItems: "center", backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 8, marginVertical: 12, paddingHorizontal: 16 },
  input: { color: LOOK.ink, flex: 1, fontSize: 16, minHeight: 44 },
  nowCard: { backgroundColor: LOOK.chip, borderRadius: 16, marginBottom: 12, padding: 12 },
  nowLabel: { color: LOOK.muted, fontSize: 12, fontWeight: "600", letterSpacing: 1, textTransform: "uppercase" },
  nowText: { color: LOOK.ink, fontSize: 16, marginTop: 2 },
  empty: { color: LOOK.muted, fontSize: 15, lineHeight: 22, marginTop: 16, textAlign: "center" },
  row: { backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 16, borderWidth: 1, flexDirection: "row", flexWrap: "wrap", marginBottom: 8 },
  rowMain: { flex: 1, padding: 12 },
  rowTitle: { color: LOOK.ink, fontSize: 16, fontWeight: "600" },
  rowPreview: { color: LOOK.soft, fontSize: 14, lineHeight: 20, marginTop: 2 },
  rowMeta: { color: LOOK.muted, fontSize: 12, marginTop: 4 },
  more: { alignItems: "center", justifyContent: "center", width: 44 },
  actions: { alignItems: "center", borderTopColor: LOOK.line, borderTopWidth: 1, flexDirection: "row", gap: 16, padding: 8, width: "100%" },
  action: { alignItems: "center", flexDirection: "row", gap: 8, minHeight: 40, paddingHorizontal: 8 },
  actionText: { color: LOOK.soft, fontSize: 15 },
  renameRow: { alignItems: "center", flexDirection: "row", flex: 1, gap: 8 },
  renameInput: { backgroundColor: LOOK.bg, borderColor: LOOK.line, borderRadius: 12, borderWidth: 1, color: LOOK.ink, flex: 1, fontSize: 15, minHeight: 40, paddingHorizontal: 12 },
  smallBtn: { alignItems: "center", backgroundColor: LOOK.accent, borderRadius: 12, justifyContent: "center", minHeight: 40, paddingHorizontal: 16 },
  smallBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "600" },
});
