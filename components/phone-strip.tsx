import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { AppState, StyleSheet, Text, View } from "react-native";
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

/** One slim row above the message box: the other phone, how it is doing, and a tap to send. Plus at most one short card that is relevant right now. */
export function PhoneStrip({ state, onOpen, onOpenPanel, onSendFile }: { state: ChatState; onOpen: () => void; onOpenPanel: () => void; onSendFile: (f: FileItem) => void }) {
  const s = state.status;
  if (!hasLink() || !state.paired) return null;
  const who = state.phoneName || (s.pcs ? "Your PC" : "Other phone");
  const bits = ["connected", s.waiting ? `${s.waiting} waiting to send` : "", s.failed ? `${s.failed} stuck` : ""].filter(Boolean);

  let card: { icon: keyof typeof MaterialIcons.glyphMap; text: string; yes: string; run: () => void; no?: () => void } | null = null;
  if (state.offersOn) {
    if (s.failed) card = { icon: "error-outline", text: `${s.failed} item${s.failed === 1 ? "" : "s"} could not be sent. Tap to look.`, yes: "See", run: onOpenPanel };
    else if (s.fromPhone) card = { icon: "inbox", text: `${s.fromPhone} new item${s.fromPhone === 1 ? "" : "s"} from your other phone.`, yes: "Open", run: onOpenPanel };
    else if (state.newFile) {
      const f = state.newFile;
      card = { icon: "send", text: `New file: ${f.name}. Send it to your other phone?`, yes: "Send", run: () => { state.dismissFile(f.path); onSendFile(f); }, no: () => state.dismissFile(f.path) };
    } else if (state.tip) {
      const t = state.tip;
      card = { icon: "lightbulb-outline", text: t.text, yes: "Got it", run: () => state.dismissTip(t.id) };
    }
  }

  return (
    <View style={styles.wrap}>
      <Pressable accessibilityRole="button" accessibilityLabel="Your other phone: send something" onPress={onOpen} style={styles.strip}>
        <MaterialIcons name={s.phones ? "smartphone" : "computer"} size={18} color={LOOK.accent} />
        <Text numberOfLines={1} style={styles.text}>
          <Text style={styles.who}>{who}</Text>
          {` · ${bits.join(" · ")}`}
        </Text>
        <Text style={styles.send}>Send</Text>
      </Pressable>
      {card ? (
        <View style={styles.card}>
          <MaterialIcons name={card.icon} size={17} color={LOOK.accent} />
          <Text numberOfLines={2} style={styles.cardText}>
            {card.text}
          </Text>
          <Pressable accessibilityRole="button" onPress={card.run} style={styles.yes}>
            <Text style={styles.yesText}>{card.yes}</Text>
          </Pressable>
          {card.no ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Not now" hitSlop={8} onPress={card.no}>
              <MaterialIcons name="close" size={18} color={LOOK.muted} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8, marginBottom: 8 },
  strip: { alignItems: "center", backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 16, borderWidth: 1, flexDirection: "row", gap: 8, minHeight: 40, paddingHorizontal: 12 },
  text: { color: LOOK.muted, flex: 1, fontSize: 13 },
  who: { color: LOOK.ink, fontWeight: "600" },
  send: { color: LOOK.accent, fontSize: 13, fontWeight: "600" },
  card: { alignItems: "center", backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 16, borderWidth: 1, flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  cardText: { color: LOOK.ink, flex: 1, fontSize: 13, lineHeight: 18 },
  yes: { alignItems: "center", backgroundColor: LOOK.accent, borderRadius: 999, justifyContent: "center", minHeight: 32, paddingHorizontal: 14 },
  yesText: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" },
});
