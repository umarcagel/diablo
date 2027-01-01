import { ScreenFade } from "@/components/screen-fade";
import { appAlert } from "@/lib/app-alert";
import { useCallback, useEffect, useState } from "react";
import { SCREEN_PANEL } from "@/constants/screen";
import { ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { Press as Pressable } from "@/components/press";
import { MaterialIcons } from "@expo/vector-icons";

import { clearShortcuts, learningOn, loadShortcuts, setLearningOn } from "@/lib/learned";
import { brainOn, brainStats, forgetBrain, setBrainOn } from "@/lib/brain";
import { forgetPersonal } from "@/lib/brain-personal";
import { Switch } from "react-native";
import { MemoryBoxPanel } from "@/components/memory-box-panel";
import { TaughtPanel } from "@/components/taught-panel";
import { SharePanel } from "@/components/share-panel";
import { askUnlock, lockEnabled, setLockEnabled } from "@/lib/app-lock";
import { lockMessage } from "@/shared/app-lock";
import { readBackupFile, saveBackupFile } from "@/lib/backup-file";
import { chatFolder, chooseChatFolder, lastSaved, saveEverything, stopSaving } from "@/lib/chat-folder";
import { relevance } from "@/shared/search";
import { parseBackupText, type BackupFile, type MemoryItem } from "@/shared/backup";
import {
  buildBackup,
  canUndoImport,
  deleteConversation,
  deleteMemory,
  importBackup,
  kv,
  loadMemories,
  previewImport,
  undoLastImport,
  type ImportSummary,
} from "@/lib/storage";

type Props = {
  onClose: () => void;
  onOpenProactive?: () => void;
  onOpenGoogle?: () => void;
  onOpenPhone?: () => void;
  /** Called after anything that changes the stored conversation (import, undo, delete). */
  onConversationChanged: () => void;
};

/**
 * Settings flow for Diablo's data: backup, restore, inspect/delete memories,
 * and the only place where conversation history can be deleted.
 */
export function DataPanel({ onClose, onConversationChanged, onOpenProactive, onOpenGoogle, onOpenPhone }: Props) {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [memQuery, setMemQuery] = useState("");
  const [learn, setLearn] = useState(true);
  const [locked, setLocked] = useState(false);
  useEffect(() => void lockEnabled().then(setLocked), []);
  const toggleLock = async (v: boolean) => {
    const r = await askUnlock(v ? "Turn on the Diablo lock" : "Turn off the Diablo lock");
    if (r !== "ok") {
      const m = lockMessage(r);
      if (m) appAlert("Lock", m);
      return;
    }
    setLocked(v);
    await setLockEnabled(v);
  };
  const [learnedN, setLearnedN] = useState(0);
  const [brain, setBrain] = useState(true);
  const [brainN, setBrainN] = useState(0);
  useEffect(() => {
    void learningOn().then(setLearn);
    void loadShortcuts().then((l) => setLearnedN(l.filter((x) => x.active).length));
    void brainOn().then(setBrain);
    void brainStats().then((b) => setBrainN(b.confirmed));
  }, []);
  const [importText, setImportText] = useState("");
  const [pending, setPending] = useState<{ backup: BackupFile; summary: ImportSummary } | null>(null);
  const [status, setStatus] = useState("");
  const [undoable, setUndoable] = useState(false);
  const [folderSet, setFolderSet] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const reloadFolder = useCallback(async () => {
    setFolderSet(Boolean(await chatFolder()));
    setSavedAt(await lastSaved());
  }, []);
  useEffect(() => {
    void reloadFolder();
  }, [reloadFolder]);
  const pickFolder = async () => {
    try {
      if (!(await chooseChatFolder())) {
        setStatus("No folder was chosen.");
        return;
      }
      const r = await saveEverything();
      setStatus(r.ok ? `Chat folder set. Saved ${r.days} day${r.days === 1 ? "" : "s"} of chats. New chats are added automatically.` : r.reason);
      await reloadFolder();
    } catch {
      setStatus("Couldn't use that folder. Try another one.");
    }
  };
  const saveAllNow = async () => {
    const r = await saveEverything();
    setStatus(r.ok ? `Saved ${r.days} day${r.days === 1 ? "" : "s"} of chats to your folder.` : r.reason);
    await reloadFolder();
  };

  const refresh = useCallback(async () => {
    setMemories(
      [...(await loadMemories(kv))].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    );
    setUndoable(await canUndoImport(kv));
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const exportBackup = async () => {
    try {
      const backup = await buildBackup(kv);
      const json = JSON.stringify(backup, null, 2);
      await Share.share({ title: "Diablo backup", message: json });
      setStatus(
        `Backup ready: ${backup.conversation.messages.length + backup.conversation.archives.flat().length} messages, ${backup.memories.length} memories, ${backup.notes.length} notes, ${backup.tasks.length} tasks.`,
      );
    } catch {
      setStatus("Couldn't create the backup. Nothing was changed.");
    }
  };

  const saveToFile = async () => {
    try {
      const backup = await buildBackup(kv);
      const r = await saveBackupFile(JSON.stringify(backup, null, 2));
      setStatus(
        r.ok
          ? `Saved “${r.name}” (${backup.conversation.messages.length + backup.conversation.archives.flat().length} messages, ${backup.memories.length} memories, ${backup.notes.length} notes, ${backup.tasks.length} tasks).`
          : r.reason,
      );
    } catch {
      setStatus("Couldn't save the file. Nothing was changed. You can still use Share backup.");
    }
  };

  const chooseFile = async () => {
    try {
      const r = await readBackupFile();
      if (!r.ok) {
        if (r.reason) setStatus(r.reason);
        return;
      }
      await checkImport(r.text);
    } catch {
      setStatus("Couldn't open that file. Nothing was changed.");
    }
  };

  const checkImport = async (text: string = importText) => {
    const result = parseBackupText(text.trim());
    if (!result.ok) {
      setPending(null);
      setStatus(`Not imported. ${result.errors.slice(0, 4).join(" ")}`);
      return;
    }
    const summary = await previewImport(kv, result.backup);
    setPending({ backup: result.backup, summary });
    setStatus("");
  };

  const applyImport = async () => {
    if (!pending) return;
    try {
      const s = await importBackup(kv, pending.backup);
      setPending(null);
      setImportText("");
      setStatus(
        `Imported ${s.messagesAdded} messages, ${s.memoriesAdded} memories, ${s.notesAdded} notes, ${s.tasksAdded} tasks. You can undo this.`,
      );
      onConversationChanged();
      await refresh();
    } catch {
      setStatus("The import failed and nothing was changed.");
    }
  };

  const undoImport = async () => {
    const ok = await undoLastImport(kv);
    setStatus(ok ? "The last import was undone." : "There is no import to undo.");
    onConversationChanged();
    await refresh();
  };

  const forget = (item: MemoryItem) => {
    appAlert("Forget this memory?", `“${item.text}”`, [
      { text: "Keep", style: "cancel" },
      {
        text: "Forget",
        style: "destructive",
        onPress: () => {
          void deleteMemory(kv, item.id).then(refresh);
        },
      },
    ]);
  };

  const confirmDelete = () => {
    appAlert(
      "Delete conversation history?",
      "Every message on this phone will be permanently removed. Notes, tasks and memories are not affected. Export a backup first if you might want it back.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete history",
          style: "destructive",
          onPress: () => {
            void deleteConversation(kv).then(() => {
              setStatus("Conversation history was deleted.");
              onConversationChanged();
            });
          },
        },
      ],
    );
  };

  const [memRows, setMemRows] = useState(60);
  const shownMemories = memQuery.trim()
    ? memories
        .map((m) => ({ m, s: relevance(m.text, memQuery) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .map((x) => x.m)
    : memories;

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close data panel" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
      <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close data panel" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={styles.title}>Your data</Text>
          </View>
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} scrollEventThrottle={200} onScroll={(e) => { const n = e.nativeEvent; if (n.contentOffset.y + n.layoutMeasurement.height > n.contentSize.height - 600) setMemRows((r) => (r < shownMemories.length ? r + 60 : r)); }}>
          <Text style={styles.body}>
            Your conversation, notes, tasks and memories are stored on this phone and kept between launches.
          </Text>

          {onOpenProactive || onOpenGoogle || onOpenPhone ? (
            <View style={{ gap: 8, marginTop: 16 }}>
              {onOpenPhone ? (
                <Pressable accessibilityRole="button" onPress={onOpenPhone} style={{ alignItems: "center", backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, flexDirection: "row", gap: 12, padding: 14 }}>
                  <MaterialIcons name="devices" size={22} color="#1F1D1B" />
                  <Text style={{ color: "#1F1D1B", flex: 1, fontSize: 15 }}>Devices</Text>
                  <MaterialIcons name="chevron-right" size={22} color="#A31621" />
                </Pressable>
              ) : null}
              {onOpenProactive ? (
                <Pressable accessibilityRole="button" onPress={onOpenProactive} style={{ alignItems: "center", backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, flexDirection: "row", gap: 12, padding: 14 }}>
                  <MaterialIcons name="notifications-active" size={22} color="#1F1D1B" />
                  <Text style={{ color: "#1F1D1B", flex: 1, fontSize: 15 }}>Proactive</Text>
                  <MaterialIcons name="chevron-right" size={22} color="#A19D96" />
                </Pressable>
              ) : null}
              {onOpenGoogle ? (
                <Pressable accessibilityRole="button" onPress={onOpenGoogle} style={{ alignItems: "center", backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, flexDirection: "row", gap: 12, padding: 14 }}>
                  <MaterialIcons name="cloud" size={22} color="#1F1D1B" />
                  <Text style={{ color: "#1F1D1B", flex: 1, fontSize: 15 }}>Google & backups</Text>
                  <MaterialIcons name="chevron-right" size={22} color="#A19D96" />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <Text style={styles.section}>Privacy</Text>
          <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
            <Text style={[styles.body, { flex: 1 }]}>Ask for your fingerprint, face or screen PIN when Diablo is opened. It locks again after you leave the app for 30 seconds.</Text>
            <Switch accessibilityLabel="Lock Diablo" value={locked} onValueChange={(v) => void toggleLock(v)} />
          </View>

          <Text style={styles.section}>Quick learning</Text>
          <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
            <Text style={[styles.body, { flex: 1 }]}>When you repeat a simple request (an alarm, a task, a note), Diablo learns it and handles it on the phone, instantly and free.{learnedN ? ` Learned so far: ${learnedN}.` : ""}</Text>
            <Switch value={learn} onValueChange={(v) => { setLearn(v); void setLearningOn(v); }} />
          </View>
          {learnedN ? (
            <Pressable android_disableSound accessibilityRole="button" onPress={() => void clearShortcuts().then(() => setLearnedN(0))} style={[styles.secondary, { marginTop: 8 }]}>
              <Text style={styles.secondaryText}>Forget what it learned</Text>
            </Pressable>
          ) : null}

          <Text style={styles.section}>Diablo's own knowledge</Text>
          <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
            <Text style={[styles.body, { flex: 1 }]}>Diablo keeps learning general knowledge from AI providers, from its own study every few hours, and from your other devices. It answers by itself when it is sure.{brainN ? ` Sure of ${brainN} answers so far.` : ""} Things you tell it about yourself stay on this phone only. Cards, PINs, passwords and contact details are never kept or shared.</Text>
            <Switch accessibilityLabel="Diablo's own knowledge" value={brain} onValueChange={(v) => { setBrain(v); void setBrainOn(v); }} />
          </View>
          {brainN ? (
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Forget what Diablo learned" onPress={() => void Promise.all([forgetBrain(), forgetPersonal()]).then(() => setBrainN(0))} style={[styles.secondary, { marginTop: 8 }]}>
              <Text style={styles.secondaryText}>Reset Diablo's knowledge</Text>
            </Pressable>
          ) : null}

          <Text style={styles.section}>Backup</Text>
          <Pressable android_disableSound accessibilityRole="button" onPress={() => void saveToFile()} style={styles.primary}>
            <Text style={styles.primaryText}>Save backup to a file</Text>
          </Pressable>
          <Text style={styles.hint}>
            Pick a folder such as Downloads or Documents. Keep the file somewhere safe, or move it to Google Drive.
          </Text>
          <Pressable android_disableSound accessibilityRole="button" onPress={() => void exportBackup()} style={[styles.secondary, { marginTop: 10 }]}>
            <Text style={styles.secondaryText}>Share backup as text</Text>
          </Pressable>

          <MemoryBoxPanel />
          <TaughtPanel />
          <SharePanel />

          <Text style={styles.section}>Chat library</Text>
          <Text style={styles.hint}>
            Keep every chat, from the very first one, as readable text files (one per day) in a folder you choose, such as Documents. They stay safe even if the app is reinstalled, and you can copy or share the folder.
          </Text>
          {folderSet ? (
            <>
              <Text style={[styles.hint, { marginTop: 8 }]}>
                Folder is set{savedAt ? ` · last saved ${savedAt.slice(0, 16).replace("T", " ")}` : ""}. New messages are added automatically.
              </Text>
              <Pressable android_disableSound accessibilityRole="button" onPress={() => void saveAllNow()} style={[styles.primary, { marginTop: 10 }]}>
                <Text style={styles.primaryText}>Save all chats now</Text>
              </Pressable>
              <Pressable android_disableSound accessibilityRole="button" onPress={() => void pickFolder()} style={[styles.secondary, { marginTop: 10 }]}>
                <Text style={styles.secondaryText}>Choose a different folder</Text>
              </Pressable>
              <Pressable
                android_disableSound
                accessibilityRole="button"
                onPress={() => void stopSaving().then(reloadFolder).then(() => setStatus("Stopped saving to the folder. Files already there are kept."))}
                style={[styles.secondary, { marginTop: 10 }]}
              >
                <Text style={styles.secondaryText}>Stop saving to the folder</Text>
              </Pressable>
            </>
          ) : (
            <Pressable android_disableSound accessibilityRole="button" onPress={() => void pickFolder()} style={[styles.primary, { marginTop: 10 }]}>
              <Text style={styles.primaryText}>Choose a folder for my chats</Text>
            </Pressable>
          )}

          <Text style={styles.section}>Restore</Text>
          <Pressable android_disableSound accessibilityRole="button" onPress={() => void chooseFile()} style={styles.primary}>
            <Text style={styles.primaryText}>Choose a backup file</Text>
          </Pressable>
          <Text style={styles.hint}>It is checked first. Nothing you already have is overwritten, and you can undo an import. Or paste a backup below.</Text>
          <TextInput
            accessibilityLabel="Paste backup JSON"
            autoCapitalize="none"
            autoCorrect={false}
            multiline
            onChangeText={(t) => {
              setImportText(t);
              setPending(null);
            }}
            placeholder="Paste a Diablo backup here"
            placeholderTextColor="#77736D"
            style={styles.paste}
            value={importText}
          />
          <Pressable android_disableSound
            accessibilityRole="button"
            disabled={!importText.trim()}
            onPress={() => void checkImport(importText)}
            style={[styles.secondary, { opacity: importText.trim() ? 1 : 0.45 }]}
          >
            <Text style={styles.secondaryText}>Check backup</Text>
          </Pressable>
          {pending ? (
            <View style={styles.preview}>
              <Text style={styles.body}>
                Valid backup. Importing adds {pending.summary.messagesAdded} messages,{" "}
                {pending.summary.memoriesAdded} memories, {pending.summary.notesAdded} notes and{" "}
                {pending.summary.tasksAdded} tasks. Nothing you already have is overwritten.
              </Text>
              <Pressable android_disableSound accessibilityRole="button" onPress={() => void applyImport()} style={styles.primary}>
                <Text style={styles.primaryText}>Import</Text>
              </Pressable>
            </View>
          ) : null}
          {undoable ? (
            <Pressable android_disableSound accessibilityRole="button" onPress={() => void undoImport()} style={styles.secondary}>
              <Text style={styles.secondaryText}>Undo last import</Text>
            </Pressable>
          ) : null}

          {status ? <Text style={styles.status}>{status}</Text> : null}

          <Text style={styles.section}>What I remember ({memories.length})</Text>
          {memories.length > 3 ? (
            <TextInput
              accessibilityLabel="Search what I remember"
              onChangeText={setMemQuery}
              placeholder="Search memories…"
              placeholderTextColor="#77736D"
              style={{ backgroundColor: "#FFFFFF", borderColor: "#E7E4DE", borderRadius: 12, borderWidth: 1, color: "#1F1D1B", fontSize: 15, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 8 }}
              value={memQuery}
            />
          ) : null}
          {memories.length === 0 ? (
            <Text style={styles.hint}>Nothing yet. Say “remember that…” and it will show up here.</Text>
          ) : shownMemories.length === 0 ? (
            <Text style={styles.hint}>No memory matches “{memQuery}”.</Text>
          ) : (
            shownMemories.slice(0, memRows).map((m) => (
              <View key={m.id} style={styles.memory}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.memoryText}>{m.text}</Text>
                  <Text style={styles.hint}>
                    {m.layer === "profile" ? "Profile" : "Fact"} · saved {m.createdAt.slice(0, 10)} ·{" "}
                    {m.source === "user_command" ? "you asked" : m.source === "agent" ? "Diablo" : "imported"}
                  </Text>
                </View>
                <Pressable android_disableSound
                  accessibilityRole="button"
                  accessibilityLabel={`Forget: ${m.text}`}
                  onPress={() => forget(m)}
                  style={styles.forget}
                >
                  <MaterialIcons name="delete-outline" size={20} color="#B4233C" />
                </Pressable>
              </View>
            ))
          )}

          <Text style={styles.section}>Danger zone</Text>
          <Pressable android_disableSound accessibilityRole="button" onPress={confirmDelete} style={styles.danger}>
            <Text style={styles.dangerText}>Delete conversation history…</Text>
          </Pressable>
          <View style={{ height: 24 }} />
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.28)" },
  panel: { ...SCREEN_PANEL },

  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  eyebrow: { color: "#77736D", fontSize: 11, fontWeight: "600", letterSpacing: 1 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 22 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  section: { color: "#A31621", fontSize: 13, fontWeight: "700", letterSpacing: 1, marginBottom: 8, marginTop: 20, textTransform: "uppercase" },
  body: { color: "#77736D", fontSize: 14, lineHeight: 21 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18, marginTop: 6 },
  status: { color: "#2E9E5B", fontSize: 13, lineHeight: 19, marginTop: 12 },
  primary: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, marginTop: 8, paddingVertical: 14 },
  primaryText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  secondary: { alignItems: "center", backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 999, borderWidth: 1, marginTop: 8, paddingVertical: 12 },
  secondaryText: { color: "#A31621", fontSize: 14, fontWeight: "600" },
  paste: { backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, color: "#1F1D1B", fontSize: 13, maxHeight: 120, minHeight: 64, padding: 12, textAlignVertical: "top" },
  preview: { backgroundColor: "#F9F8F5", borderRadius: 16, marginTop: 10, padding: 12 },
  memory: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 16, flexDirection: "row", gap: 8, marginBottom: 8, padding: 12 },
  memoryText: { color: "#1F1D1B", fontSize: 14, lineHeight: 20 },
  forget: { alignItems: "center", height: 40, justifyContent: "center", width: 40 },
  danger: { alignItems: "center", borderColor: "#B4233C", borderRadius: 999, borderWidth: 1, paddingVertical: 12 },
  dangerText: { color: "#B4233C", fontSize: 14, fontWeight: "600" },
});
