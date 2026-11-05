import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";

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
import { LOOK } from "@/constants/look";
import type { StoredMessage } from "@/shared/backup";

type Props = {
  messages: StoredMessage[];
  /** Shown before the first message when the conversation is empty. */
  emptyState?: ReactNode;
  /** Ephemeral content that follows the last message (progress, typing indicator). */
  children?: ReactNode;
};

/**
 * Conversation view that stays anchored to the newest message.
 *
 * - New content scrolls to the end while following.
 * - If the user scrolls up on purpose, their position is preserved and a small
 *   arrow appears; tapping it scrolls smoothly to the newest message, hides
 *   the arrow and resumes following.
 */
export function ChatList({ messages, emptyState, children }: Props) {
  const scrollRef = useRef<ScrollView>(null);
  const follow = useRef<FollowState>(initialFollowState);
  const metrics = useRef<ScrollMetrics>({ offsetY: 0, contentHeight: 0, viewportHeight: 0 });
  const dragging = useRef(false);
  const momentum = useRef(false);
  const ignoreUserUntil = useRef(0);
  const [showJump, setShowJump] = useState(false);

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
        {messages.length === 0 ? emptyState : null}
        {messages.map((message) => (
          <Bubble key={message.id} message={message} />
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

function Bubble({ message }: { message: StoredMessage }) {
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
        accessibilityHint="Long press to copy this message"
        onLongPress={() => void doCopy()}
        delayLongPress={350}
        style={[styles.bubble, isUser ? styles.userBubble : styles.assistantBubble, isError && styles.errorBubble]}
      >
        {message.kind === "voice" ? (
          <View style={styles.voiceTag}>
            <MaterialIcons name="mic" size={13} color={LOOK.muted} />
            <Text style={styles.voiceTagText}>Voice</Text>
          </View>
        ) : null}
        <Text style={[styles.bubbleText, isUser ? styles.userText : styles.assistantText]}>
          {linkify(message.text).map((part, i) =>
            part.url ? (
              <Text key={i} onPress={() => openLink(part.url as string)} style={{ color: LOOK.accent, textDecorationLine: "underline" }}>
                {part.text}
              </Text>
            ) : (
              part.text
            ),
          )}
        </Text>
      </Pressable>
      <Pressable
        android_disableSound
        accessibilityRole="button"
        accessibilityLabel={copied ? "Copied" : "Copy this message"}
        hitSlop={10}
        onPress={() => void doCopy()}
        style={styles.copyRow}
      >
        <MaterialIcons name={copied ? "check" : "content-copy"} size={17} color={copied ? LOOK.accent : LOOK.muted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  list: { flex: 1 },
  content: { gap: 18, paddingBottom: 18, paddingTop: 6 },
  bubble: { maxWidth: "100%" },
  userBubble: {
    alignSelf: "flex-end",
    backgroundColor: LOOK.bubble,
    borderColor: LOOK.line,
    borderRadius: 20,
    borderWidth: 1,
    maxWidth: "86%",
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  assistantBubble: { alignSelf: "stretch", paddingHorizontal: 2 },
  errorBubble: { borderLeftColor: LOOK.danger, borderLeftWidth: 2, paddingLeft: 12 },
  bubbleText: { fontSize: 16, lineHeight: 24 },
  userText: { color: LOOK.ink },
  assistantText: { color: LOOK.ink, fontFamily: LOOK.serif, fontSize: 18, lineHeight: 28 },
  copyRow: { alignItems: "center", flexDirection: "row", gap: 4, marginTop: 4, paddingHorizontal: 8, paddingVertical: 4 },
  copyText: { color: LOOK.muted, fontSize: 12 },
  voiceTag: { alignItems: "center", flexDirection: "row", gap: 4, marginBottom: 3 },
  voiceTagText: { color: LOOK.muted, fontSize: 11, fontWeight: "600", letterSpacing: 0.5 },
  toolRow: { alignItems: "center", alignSelf: "flex-start", flexDirection: "row", gap: 6, paddingHorizontal: 2 },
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
