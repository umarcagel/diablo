import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, AppState, StyleSheet, Text, View } from "react-native";
import { appAlert } from "@/lib/app-alert";
import { Press as Pressable } from "@/components/press";

import { LOOK } from "@/constants/look";
import { categoryFiles } from "@/lib/storage-api";
import { getConfig, hasLink, listQueue, loadReceived } from "@/lib/link";
import { kv, loadNotes, loadTasks } from "@/lib/storage";
import { nextTip, statusLine, type Status, type Tip } from "@/shared/chat-offers";
import type { FileItem } from "@/shared/files";

export const OFFERS_KEY = "diablo.chat.offers"; // "off" hides cards and tips
const DISMISSED_KEY = "diablo.chat.dismissed.v1";
const USED_KEY = "diablo.chat.used.v1";

async function readList(key: string): Promise<string[]> {
  try {
    const v = JSON.parse((await kv.getItem(key)) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(-200) : [];
  } catch {
    return [];
  }
}
async function addToList(key: string, id: string): Promise<void> {
  try {
    const cur = await readList(key);
    if (!cur.includes(id)) await kv.setItem(key, JSON.stringify([...cur, id]));
  } catch {
    /* best effort */
  }
}
/** Remembers that a feature was used so the "What can I do?" examples move on to others. */
export const markUsed = (feature: string) => addToList(USED_KEY, feature);
export const loadUsed = () => readList(USED_KEY);

export type ChatState = {
  status: Status;
  line: string;
  phoneName: string;
  paired: boolean;
  notes: number;
  offersOn: boolean;
  newFile: FileItem | null;
  tip: Tip | null;
  reload: () => void;
  dismissFile: (path: string) => void;
  dismissTip: (id: string) => void;
};

const EMPTY: Status = { phones: 0, pcs: 0, waiting: 0, failed: 0, tasksToday: 0, fromPhone: 0 };

/** Everything the chat screen shows about the other phone, worked out on this phone. Re-reads when the app comes to the front. */
export function useChatState(): ChatState {
  const [status, setStatus] = useState<Status>(EMPTY);
  const [phoneName, setPhoneName] = useState("");
  const [notes, setNotes] = useState(0);
  const [offersOn, setOffersOn] = useState(true);
  const [newFile, setNewFile] = useState<FileItem | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);

  const reload = useCallback(() => {
    void (async () => {
      try {
        const cfg = hasLink() ? getConfig() : null;
        const peers = cfg?.peers ?? [];
        const pcs = cfg?.pcs ?? [];
        const q = hasLink() ? listQueue() : [];
        const rec = hasLink() ? await loadReceived() : [];
        const today = new Date();
        const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
        const [tasks, noteList, off, dismissed] = await Promise.all([loadTasks(kv), loadNotes(kv), kv.getItem(OFFERS_KEY), readList(DISMISSED_KEY)]);
        const on = off !== "off";
        setOffersOn(on);
        setNotes(noteList.length);
        setPhoneName(peers[0]?.name ?? "");
        setStatus({
          phones: peers.length,
          pcs: pcs.length,
          waiting: q.filter((x) => x.state !== "failed").length,
          failed: q.filter((x) => x.state === "failed").length,
          tasksToday: tasks.filter((t) => !t.done && !t.dropped && !!t.dueDate && t.dueDate <= day).length,
          fromPhone: rec.filter((r) => !r.done && r.kind !== "ring").length,
        });
        setTip(on ? nextTip({ phones: peers.length, pcs: pcs.length, notes: noteList.length, dismissed }) : null);
        // A fresh install file or PDF from today is worth offering to send across.
        let found: FileItem | null = null;
        if (on && peers.length) {
          for (const kind of ["apk", "document"]) {
            const f = categoryFiles(kind, "date", 0, 1, 0, 1).items[0];
            if (f && !dismissed.includes(f.path) && (kind === "apk" || /\.pdf$/i.test(f.name))) {
              found = f;
              break;
            }
          }
        }
        setNewFile(found);
      } catch {
        /* the strip simply stays quiet */
      }
    })();
  }, []);

  useEffect(() => {
    reload();
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") setTimeout(reload, 1200);
    });
    const t = setInterval(reload, 20000);
    return () => {
      sub.remove();
      clearInterval(t);
    };
  }, [reload]);

  return {
    status,
    line: statusLine(status),
    phoneName,
    paired: status.phones + status.pcs > 0,
    notes,
    offersOn,
    newFile,
    tip,
    reload,
    dismissFile: (path) => {
      setNewFile(null);
      void addToList(DISMISSED_KEY, path);
    },
    dismissTip: (id) => {
      setTip(null);
      void addToList(DISMISSED_KEY, id);
    },
  };
}

/** A small round button. When it wants attention it gently bobs, so it is clear it can be tapped. */
function Dot({ icon, label, badge, bob, tint, onPress }: { icon: keyof typeof MaterialIcons.glyphMap; label: string; badge?: string; bob?: boolean; tint?: string; onPress: () => void }) {
  const y = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!bob) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(y, { toValue: -3, duration: 700, useNativeDriver: true }),
        Animated.timing(y, { toValue: 0, duration: 700, useNativeDriver: true }),
        Animated.delay(1800),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [bob, y]);
  return (
    <Animated.View style={{ transform: [{ translateY: y }] }}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={onPress} style={styles.dot}>
        <MaterialIcons name={icon} size={18} color={tint ?? LOOK.accent} />
        {badge ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

/** A few icon-sized buttons above the message box: your other phone (tap to send), items waiting, new items received, a file worth sending, a tip. */
export function PhoneStrip({ state, onOpen, onOpenPanel, onSendFile }: { state: ChatState; onOpen: () => void; onOpenPanel: () => void; onSendFile: (f: FileItem) => void }) {
  const s = state.status;
  if (!hasLink() || !state.paired) return null;
  const who = state.phoneName || (s.pcs ? "Your PC" : "Other phone");
  const f = state.offersOn ? state.newFile : null;
  const tip = state.offersOn ? state.tip : null;
  return (
    <View style={styles.row}>
      <Dot icon={s.phones ? "smartphone" : "computer"} label={`${who} is connected. Tap to send something.`} onPress={onOpen} />
      {s.waiting ? <Dot icon="schedule" label={`${s.waiting} waiting to send`} badge={String(s.waiting)} onPress={onOpenPanel} /> : null}
      {s.failed && state.offersOn ? <Dot icon="error-outline" label={`${s.failed} stuck. Tap to look.`} badge={String(s.failed)} bob tint={LOOK.danger} onPress={onOpenPanel} /> : null}
      {s.fromPhone && state.offersOn ? <Dot icon="inbox" label={`${s.fromPhone} new from your other phone`} badge={String(s.fromPhone)} bob onPress={onOpenPanel} /> : null}
      {f ? (
        <Dot
          icon="send"
          label={`New file ${f.name}. Send it to your other phone?`}
          bob
          onPress={() =>
            appAlert("Send to your other phone?", f.name, [
              { text: "Not now", style: "cancel", onPress: () => state.dismissFile(f.path) },
              { text: "Send", onPress: () => { state.dismissFile(f.path); onSendFile(f); } },
            ])
          }
        />
      ) : null}
      {tip ? <Dot icon="lightbulb-outline" label="A tip" bob onPress={() => appAlert("Tip", tip.text.replace(/^Tip: /, ""), [{ text: "Got it", onPress: () => state.dismissTip(tip.id) }])} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, paddingHorizontal: 4 },
  dot: { alignItems: "center", backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 999, borderWidth: 1, height: 38, justifyContent: "center", width: 38 },
  badge: { alignItems: "center", backgroundColor: LOOK.accent, borderRadius: 999, height: 16, justifyContent: "center", minWidth: 16, paddingHorizontal: 4, position: "absolute", right: -3, top: -3 },
  badgeText: { color: "#FFFFFF", fontSize: 10, fontWeight: "700" },
});
