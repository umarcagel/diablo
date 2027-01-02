import { FileIcon } from "@/components/art-icons";
import { useChatSize } from "@/lib/chat-prefs";
import { LINE, paragraphs, sizeOf } from "@/shared/chat-prefs";
import { MaterialIcons } from "@expo/vector-icons";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ScrollView, Share, StyleSheet, Text, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { Press as Pressable } from "@/components/press";

import {
  initialFollowState,
  onContentChange,
  onJumpPressed,
  onScroll,
  type FollowState,
  type ScrollMetrics,
} from "@/shared/scroll-follow";
import { openLink } from "@/components/key-links";
import { copyText } from "@/lib/clipboard";
import { ICONS, kindOf } from "@/shared/files";
import { pathsIn } from "@/shared/path-cards";
import { touched } from "@/lib/calm";
import { LOOK } from "@/constants/look";
import type { StoredMessage } from "@/shared/backup";

type Props = {
  messages: StoredMessage[];
  /** Shown before the first message when the conversation is empty. */
  emptyState?: ReactNode;
  /** Ephemeral content that follows the last message (progress, typing indicator). */
  children?: ReactNode;
  /** Long-press (or the dots) on a message opens its actions. */
  onActions?: (message: StoredMessage) => void;
  /** A file card under a reply was tapped. */
  onOpenPath?: (path: string, name: string) => void;
  /** The send icon on a file card: send that file to the other phone. */
  onSendPath?: (path: string, name: string) => void;
  /** The bin icon on a file card. */
  onDeletePath?: (path: string, name: string) => void;
  /** Buttons under "Saved as a note" replies. */
  onNoteCard?: (title: string, act: "open" | "phone") => void;
  /** Ids of pinned messages; they show a pin mark. */
  pinnedIds?: Set<string>;
  /** Older messages are kept safe but not shown; this button brings the next batch back above the first message. */
  onLoadOlder?: () => void;
};

/**
 * Conversation view that stays anchored to the newest message.
 *
 * - New content scrolls to the end while following.
 * - If the user scrolls up on purpose, their position is preserved and a small
 *   arrow appears; tapping it scrolls smoothly to the newest message, hides
 *   the arrow and resumes following.
 */
export function ChatList({ messages, emptyState, children, onActions, onOpenPath, onSendPath, onDeletePath, onNoteCard, pinnedIds, onLoadOlder }: Props) {
  const scrollRef = useRef<ScrollView>(null);
  const follow = useRef<FollowState>(initialFollowState);
  const metrics = useRef<ScrollMetrics>({ offsetY: 0, contentHeight: 0, viewportHeight: 0 });
  const dragging = useRef(false);
  const momentum = useRef(false);
  const ignoreUserUntil = useRef(0);
  const [showJump, setShowJump] = useState(false);
  // The handlers are recreated on every render of the chat screen. Bubbles get steady stand-ins that always call the newest
  // handler, so a bubble is redrawn only when its own message changes (typing, voice and progress no longer redraw every message).
  const latest = useRef({ onActions, onOpenPath, onSendPath, onDeletePath, onNoteCard });
  latest.current = { onActions, onOpenPath, onSendPath, onDeletePath, onNoteCard };
  const has = { a: !!onActions, o: !!onOpenPath, s: !!onSendPath, d: !!onDeletePath, n: !!onNoteCard };
  const steady = useMemo(() => ({
    onActions: has.a ? (m: StoredMessage) => latest.current.onActions?.(m) : undefined,
    onOpenPath: has.o ? (p: string, n: string) => latest.current.onOpenPath?.(p, n) : undefined,
    onSendPath: has.s ? (p: string, n: string) => latest.current.onSendPath?.(p, n) : undefined,
    onDeletePath: has.d ? (p: string, n: string) => latest.current.onDeletePath?.(p, n) : undefined,
    onNoteCard: has.n ? (t: string, a: "open" | "phone") => latest.current.onNoteCard?.(t, a) : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [has.a, has.o, has.s, has.d, has.n]);

  const apply = useCallback((next: FollowState) => {
    if (next === follow.current) return;
    const jumpChanged = next.showJump !== follow.current.showJump;
    follow.current = next;
    if (jumpChanged) setShowJump(next.showJump);
  }, []);

  const scrollToEnd = useCallback((animated: boolean) => {
    requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated }));
  }, []);

  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    touched();
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    metrics.current = {
      offsetY: contentOffset.y,
      contentHeight: contentSize.height,
      viewportHeight: layoutMeasurement.height,
    };
    const userDriven =
      (dragging.current || momentum.current) && Date.now() > ignoreUserUntil.current;
    apply(onScroll(follow.current, metrics.current, userDriven));
  };

  const handleContentSizeChange = (_w: number, h: number) => {
    metrics.current = { ...metrics.current, contentHeight: h };
    if (onContentChange(follow.current).scrollToEnd) scrollToEnd(false);
  };

  const handleLayout = (e: LayoutChangeEvent) => {
    metrics.current = { ...metrics.current, viewportHeight: e.nativeEvent.layout.height };
    // The keyboard opening or a status bar change resizes the view: stay at the newest message.
    if (onContentChange(follow.current).scrollToEnd) scrollToEnd(false);
  };

  const jumpToLatest = () => {
    ignoreUserUntil.current = Date.now() + 900;
    apply(onJumpPressed());
    scrollRef.current?.scrollToEnd({ animated: true });
  };

  // A new message always re-checks the anchor (covers sending, receiving,
  // transcription, tool results and spoken responses all adding messages).
  const count = messages.length;
  useEffect(() => {
    if (onContentChange(follow.current).scrollToEnd) scrollToEnd(false);
  }, [count, scrollToEnd]);

  return (
    <View style={styles.wrap}>
      <ScrollView
        ref={scrollRef}
        style={styles.list}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        onScroll={handleScroll}
        onContentSizeChange={handleContentSizeChange}
        onLayout={handleLayout}
        onScrollBeginDrag={() => {
          dragging.current = true;
        }}
        onScrollEndDrag={() => {
          dragging.current = false;
        }}
        onMomentumScrollBegin={() => {
          momentum.current = true;
        }}
        onMomentumScrollEnd={() => {
          momentum.current = false;
        }}
      >
        {onLoadOlder ? (
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Show earlier messages" onPress={onLoadOlder} style={{ alignItems: "center", alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: 16 }}>
            <Text style={{ color: LOOK.accent, fontSize: 13 }}>Earlier messages</Text>
          </Pressable>
        ) : null}
        {messages.length === 0 ? emptyState : null}
        {messages.filter((m) => m.kind !== "tool").map((message) => (
          <Bubble key={message.id} message={message} onActions={steady.onActions} onOpenPath={steady.onOpenPath} onSendPath={steady.onSendPath} onDeletePath={steady.onDeletePath} onNoteCard={steady.onNoteCard} pinned={pinnedIds?.has(message.id) ?? false} />
        ))}
        {children}
      </ScrollView>

      {showJump ? (
        <Pressable android_disableSound
          accessibilityRole="button"
          accessibilityLabel="Jump to latest message"
          hitSlop={10}
          onPress={jumpToLatest}
          style={styles.jump}
        >
          <MaterialIcons name="keyboard-arrow-down" size={24} color={LOOK.ink} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Splits text into plain parts and web links so links can be tapped. */
function linkify(text: string): { text: string; url?: string }[] {
  const out: { text: string; url?: string }[] = [];
  const re = /https?:\/\/[^\s)]+[^\s).,;:!?]/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: m[0], url: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out.length ? out : [{ text }];
}

const Bubble = memo(function Bubble({ message, onActions, onOpenPath, onSendPath, onDeletePath, onNoteCard, pinned }: { onDeletePath?: (path: string, name: string) => void; onNoteCard?: (title: string, act: "open" | "phone") => void; onSendPath?: (path: string, name: string) => void; pinned?: boolean; message: StoredMessage; onActions?: (m: StoredMessage) => void; onOpenPath?: (path: string, name: string) => void }) {
  const px = sizeOf(useChatSize());
  const [copied, setCopied] = useState(false);
  const doCopy = async () => {
    const ok = await copyText(message.text);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };
  if (message.kind === "tool") {
    return (
      <View style={styles.toolRow}>
        <MaterialIcons name="bolt" size={14} color={LOOK.muted} />
        <Text style={styles.toolText}>{message.text}</Text>
      </View>
    );
  }
  const isUser = message.role === "user";
  const isError = message.kind === "error";
  return (
    <View style={{ alignItems: isUser ? "flex-end" : "flex-start" }}>
      <Pressable
        android_disableSound
        accessibilityHint="Long press for actions on this message"
        onLongPress={() => (onActions ? onActions(message) : void doCopy())}
        delayLongPress={350}
        style={[styles.bubble, isUser ? styles.userBubble : styles.assistantBubble, isError && styles.errorBubble]}
      >
        {message.kind === "voice" ? (
          <View style={styles.voiceTag}>
            <MaterialIcons name="mic" size={13} color={LOOK.muted} />
            <Text style={styles.voiceTagText}>Voice</Text>
          </View>
        ) : null}
        <View style={{ gap: 12 }}>
          {(isUser ? [message.text] : paragraphs(message.text)).map((para, pi) => (
            <Text key={pi} style={[styles.bubbleText, isUser ? styles.userText : styles.assistantText, { fontSize: isUser ? px.mine : px.reply, lineHeight: Math.round((isUser ? px.mine : px.reply) * LINE) }]}>
              {linkify(para).map((part, i) =>
                part.url ? (
                  <Text key={i} onPress={() => openLink(part.url as string)} style={{ color: LOOK.accent, textDecorationLine: "underline" }}>
                    {part.text}
                  </Text>
                ) : (
                  part.text
                ),
              )}
            </Text>
          ))}
        </View>
      </Pressable>
      {onOpenPath && message.role === "assistant" && message.kind === "text"
        ? pathsIn(message.text).map((c) => (
            <Pressable key={c.path} android_disableSound accessibilityRole="button" accessibilityLabel={`Open ${c.name}`} onPress={() => onOpenPath(c.path, c.name)} style={styles.card}>
              <FileIcon kind={kindOf({ name: c.name, dir: false })} size={34} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={styles.cardName}>{c.name}</Text>
                <Text numberOfLines={1} style={styles.cardFolder}>{c.folder}</Text>
              </View>
              {onDeletePath ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${c.name}`} hitSlop={10} onPress={() => onDeletePath(c.path, c.name)}>
                  <MaterialIcons name="delete-outline" size={20} color={LOOK.muted} />
                </Pressable>
              ) : null}
              {onSendPath ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`Send ${c.name} to my other phone`} hitSlop={10} onPress={() => onSendPath(c.path, c.name)}>
                  <MaterialIcons name="send" size={20} color={LOOK.accent} />
                </Pressable>
              ) : null}
              <MaterialIcons name="chevron-right" size={20} color={LOOK.muted} />
            </Pressable>
          ))
        : null}
      {onNoteCard && message.role === "assistant" && message.kind === "text" && /^Saved as a note: “/.test(message.text) ? (
        <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
          {(["open", "phone"] as const).map((act) => (
            <Pressable key={act} accessibilityRole="button" onPress={() => onNoteCard((/^Saved as a note: “(.+?)”/.exec(message.text) ?? [])[1] ?? "", act)} style={styles.noteBtn}>
              <MaterialIcons name={act === "open" ? "edit" : "smartphone"} size={15} color={LOOK.accent} />
              <Text style={styles.noteBtnText}>{act === "open" ? "Open notes" : "Send to my phone"}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: "row" }}>
      <Pressable
        android_disableSound
        accessibilityRole="button"
        accessibilityLabel={copied ? "Copied" : "Copy this message"}
        hitSlop={10}
        onPress={() => void doCopy()}
        style={styles.copyRow}
      >
        <MaterialIcons name={copied ? "check" : "content-copy"} size={15} color={copied ? LOOK.accent : LOOK.muted} />
      </Pressable>
      {!isUser && message.kind === "text" ? (
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Share this reply" hitSlop={10} onPress={() => void Share.share({ message: message.text })} style={styles.copyRow}>
          <MaterialIcons name="ios-share" size={15} color={LOOK.muted} />
        </Pressable>
      ) : null}
      {pinned ? (
        <View style={styles.copyRow} accessibilityLabel="Pinned">
          <MaterialIcons name="push-pin" size={15} color={LOOK.accent} />
        </View>
      ) : null}
      {onActions ? (
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="More actions" hitSlop={10} onPress={() => onActions(message)} style={styles.copyRow}>
          <MaterialIcons name="more-horiz" size={17} color={LOOK.muted} />
        </Pressable>
      ) : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  list: { flex: 1 },
  content: { gap: 12, paddingBottom: 12, paddingTop: 4 },
  bubble: { maxWidth: "100%" },
  userBubble: {
    alignSelf: "flex-end",
    backgroundColor: LOOK.bubble,
    borderColor: LOOK.line,
    borderRadius: 16,
    borderWidth: 1,
    maxWidth: "86%",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  assistantBubble: { alignSelf: "stretch", paddingHorizontal: 2 },
  errorBubble: { borderLeftColor: LOOK.danger, borderLeftWidth: 2, paddingLeft: 12 },
  bubbleText: { fontSize: 16, lineHeight: 24 },
  userText: { color: LOOK.ink },
  assistantText: { color: LOOK.ink, fontFamily: LOOK.serif, fontSize: 18, lineHeight: 28 },
  noteBtn: { alignItems: "center", backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 4, minHeight: 32, paddingHorizontal: 12 },
  noteBtnText: { color: LOOK.ink, fontSize: 13 },
  card: { alignItems: "center", backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 16, borderWidth: 1, flexDirection: "row", gap: 12, marginTop: 8, minHeight: 56, paddingHorizontal: 12 },
  cardName: { color: LOOK.ink, fontSize: 15, fontWeight: "600" },
  cardFolder: { color: LOOK.muted, fontSize: 12 },
  copyRow: { alignItems: "center", flexDirection: "row", gap: 4, marginTop: 0, opacity: 0.7, paddingHorizontal: 6, paddingVertical: 2 },
  copyText: { color: LOOK.muted, fontSize: 12 },
  voiceTag: { alignItems: "center", flexDirection: "row", gap: 4, marginBottom: 4 },
  voiceTagText: { color: LOOK.muted, fontSize: 11, fontWeight: "600", letterSpacing: 0.5 },
  toolRow: { alignItems: "center", alignSelf: "flex-start", flexDirection: "row", gap: 8, paddingHorizontal: 2 },
  toolText: { color: LOOK.muted, fontSize: 13 },
  jump: {
    alignItems: "center",
    backgroundColor: LOOK.card,
    borderColor: LOOK.line,
    borderRadius: 999,
    borderWidth: 1,
    bottom: 10,
    elevation: 3,
    height: 38,
    justifyContent: "center",
    position: "absolute",
    right: 4,
    width: 38,
  },
});
