import { calm } from "@/lib/calm";
import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, AppState, StyleSheet, Text, View } from "react-native";
import { appAlert } from "@/lib/app-alert";
import { Press as Pressable } from "@/components/press";

import { LOOK } from "@/constants/look";
import { categoryFiles } from "@/lib/storage-api";
import { getConfig, hasLink, nativeLink, listQueue, loadReceived, progress, receiving, setOffersNative, stopRinging, type Progress } from "@/lib/link";
import { kv, loadNotes, loadTasks } from "@/lib/storage";
import { nextTip, statusLine, type Status, type Tip } from "@/shared/chat-offers";
import { humanSize, percent } from "@/shared/link";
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
  xfer: Progress | null;
  ringing: boolean;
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
  const [xfer, setXfer] = useState<Progress | null>(null);
  const [ringing, setRinging] = useState(false);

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
        setOffersNative(on);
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
    try { if (hasLink() && !receiving().running) nativeLink()?.start(); } catch { /* the quiet repair in the service tries again */ }
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") setTimeout(reload, 1200);
    });
    const t = setInterval(() => { if (calm()) reload(); }, 20000);
    // A file moving to or from another phone: look every second while the app is in front (cheap, in memory).
    const tick = setInterval(() => {
      if (AppState.currentState !== "active" || !hasLink() || !calm()) return;
      const p = progress();
      setRinging(receiving().ringing);
      setXfer((cur) => (p.active ? p : cur ? null : cur));
      if (!p.active) setXfer(null);
    }, 1000);
    return () => {
      sub.remove();
      clearInterval(t);
      clearInterval(tick);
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
    xfer,
    ringing,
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

/** A small pill in the same style as the Search / Notes / Alarm chips. When it wants attention it bobs gently so it is clear it can be tapped. */
function Chip({ icon, label, text, bob, tint, onPress }: { icon: keyof typeof MaterialIcons.glyphMap; label: string; text: string; bob?: boolean; tint?: string; onPress: () => void }) {
  const y = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!bob) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(y, { toValue: -2, duration: 700, useNativeDriver: true }),
        Animated.timing(y, { toValue: 0, duration: 700, useNativeDriver: true }),
        Animated.delay(2000),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [bob, y]);
  return (
    <Animated.View style={{ transform: [{ translateY: y }] }}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.chip}>
        <MaterialIcons name={icon} size={15} color={tint ?? LOOK.accent} />
        <Text numberOfLines={1} style={styles.chipText}>{text}</Text>
      </Pressable>
    </Animated.View>
  );
}

/** Files moving between the phones, shown right in the chat with a bar. */
export function TransferCard({ xfer }: { xfer: Progress }) {
  const pct = xfer.total > 0 ? percent(xfer.done, xfer.total) : 0;
  return (
    <View style={styles.xfer}>
      <MaterialIcons name={xfer.dir === "receive" ? "download" : "upload"} size={18} color={LOOK.accent} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={styles.xferTitle}>
          {xfer.dir === "receive" ? "Receiving" : "Sending"} {xfer.name}
          {xfer.who ? (xfer.dir === "receive" ? ` from ${xfer.who}` : ` to ${xfer.who}`) : ""}
        </Text>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.max(2, pct)}%` }]} />
        </View>
        <Text style={styles.xferSub}>{xfer.total > 0 ? `${humanSize(xfer.done)} of ${humanSize(xfer.total)} · ${pct}%` : humanSize(xfer.done)}</Text>
      </View>
    </View>
  );
}

/** Small pills above the message box: your other phone (tap to send), items waiting, new items received, a file worth sending, a tip. */
export function PhoneStrip({ state, onOpen, onOpenPanel, onSendFile }: { state: ChatState; onOpen: () => void; onOpenPanel: () => void; onSendFile: (f: FileItem) => void }) {
  const s = state.status;
  const stop = state.ringing ? (
    <View style={styles.row}>
      <Chip icon="notifications-off" label="Stop this phone ringing" text="Stop ringing" bob tint={LOOK.danger} onPress={stopRinging} />
    </View>
  ) : null;
  if (!hasLink() || !state.paired) return state.xfer || stop ? <View style={styles.wrap}>{stop}{state.xfer ? <TransferCard xfer={state.xfer} /> : null}</View> : null;
  const who = state.phoneName || (s.pcs ? "My PC" : "My phone");
  const f = state.offersOn ? state.newFile : null;
  const tip = state.offersOn ? state.tip : null;
  return (
    <View style={styles.wrap}>
      {stop}
      {state.xfer ? <TransferCard xfer={state.xfer} /> : null}
      <View style={styles.row}>
        <Chip icon={s.phones ? "smartphone" : "computer"} label={`${who} is connected. Tap to send something.`} text={who} onPress={onOpen} />
        {s.waiting ? <Chip icon="schedule" label={`${s.waiting} waiting to send`} text={`${s.waiting} waiting`} onPress={onOpenPanel} /> : null}
        {s.failed && state.offersOn ? <Chip icon="error-outline" label={`${s.failed} stuck. Tap to look.`} text={`${s.failed} stuck`} bob tint={LOOK.danger} onPress={onOpenPanel} /> : null}
        {s.fromPhone && state.offersOn ? <Chip icon="inbox" label={`${s.fromPhone} new from your other phone`} text={`${s.fromPhone} new`} bob onPress={onOpenPanel} /> : null}
        {f ? (
          <Chip
            icon="send"
            label={`New file ${f.name}. Send it to your other phone?`}
            text="Send new file"
            bob
            onPress={() =>
              appAlert("Send to your other phone?", f.name, [
                { text: "Not now", style: "cancel", onPress: () => state.dismissFile(f.path) },
                { text: "Send", onPress: () => { state.dismissFile(f.path); onSendFile(f); } },
              ])
            }
          />
        ) : null}
        {tip ? <Chip icon="lightbulb-outline" label="A tip" text="Tip" bob onPress={() => appAlert("Tip", tip.text.replace(/^Tip: /, ""), [{ text: "Got it", onPress: () => state.dismissTip(tip.id) }])} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  row: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8, paddingHorizontal: 4 },
  chip: { alignItems: "center", backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 4, minHeight: 32, paddingHorizontal: 12 },
  chipText: { color: LOOK.soft, fontSize: 13, maxWidth: 160 },
  xfer: { alignItems: "center", backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 16, borderWidth: 1, flexDirection: "row", gap: 12, marginBottom: 8, padding: 12 },
  xferTitle: { color: LOOK.ink, fontSize: 13, fontWeight: "600" },
  xferSub: { color: LOOK.muted, fontSize: 12, marginTop: 4 },
  track: { backgroundColor: LOOK.line, borderRadius: 999, height: 6, marginTop: 6, overflow: "hidden" },
  fill: { backgroundColor: LOOK.accent, borderRadius: 999, height: 6 },
});
