import { MaterialIcons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

type ReviewProps = {
  transcript: string;
  onChange: (text: string) => void;
  onSend: () => void;
  onDiscard: () => void;
  /** Seconds until the transcript is sent automatically, or null when auto-send is off or cancelled. */
  secondsLeft: number | null;
  onEditStart: () => void;
};

/** Shows what Diablo heard before anything is sent, so it can be corrected. */
export function TranscriptReview({
  transcript,
  onChange,
  onSend,
  onDiscard,
  secondsLeft,
  onEditStart,
}: ReviewProps) {
  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <MaterialIcons name="hearing" size={16} color="#B3202A" />
        <Text style={styles.label}>I heard</Text>
        {secondsLeft !== null ? (
          <Text style={styles.countdown}>Sending in {secondsLeft}s</Text>
        ) : null}
      </View>
      <TextInput
        accessibilityLabel="Transcript. Edit before sending."
        multiline
        onChangeText={onChange}
        onFocus={onEditStart}
        style={styles.input}
        value={transcript}
        placeholderTextColor="#8C7A7D"
      />
      <View style={styles.actions}>
        <Pressable android_disableSound
          accessibilityRole="button"
          accessibilityLabel="Discard transcript"
          onPress={onDiscard}
          style={[styles.button, styles.secondary]}
        >
          <Text style={styles.secondaryText}>Discard</Text>
        </Pressable>
        <Pressable android_disableSound
          accessibilityRole="button"
          accessibilityLabel="Send transcript"
          disabled={!transcript.trim()}
          onPress={onSend}
          style={[styles.button, styles.primary, { opacity: transcript.trim() ? 1 : 0.45 }]}
        >
          <Text style={styles.primaryText}>Send now</Text>
        </Pressable>
      </View>
    </View>
  );
}

type ErrorProps = {
  title: string;
  detail: string;
  busy: boolean;
  canRetry: boolean;
  canReplay: boolean;
  onRetry: () => void;
  onReplay: () => void;
  onDismiss: () => void;
};

/** Actionable voice failure: nothing was sent, the recording is kept for retry. */
export function VoiceErrorCard({
  title,
  detail,
  busy,
  canRetry,
  canReplay,
  onRetry,
  onReplay,
  onDismiss,
}: ErrorProps) {
  return (
    <View style={[styles.card, styles.errorCard]}>
      <View style={styles.headerRow}>
        <MaterialIcons name="error-outline" size={16} color="#B4233C" />
        <Text style={[styles.label, { color: "#B4233C" }]}>{title}</Text>
      </View>
      <Text style={styles.detail}>{detail}</Text>
      <Text style={styles.reassure}>Nothing was sent.</Text>
      <View style={styles.actions}>
        <Pressable android_disableSound
          accessibilityRole="button"
          accessibilityLabel="Dismiss voice error"
          onPress={onDismiss}
          style={[styles.button, styles.secondary]}
        >
          <Text style={styles.secondaryText}>Dismiss</Text>
        </Pressable>
        {canReplay ? (
          <Pressable android_disableSound
            accessibilityRole="button"
            accessibilityLabel="Play the recording"
            onPress={onReplay}
            style={[styles.button, styles.secondary]}
          >
            <Text style={styles.secondaryText}>Play</Text>
          </Pressable>
        ) : null}
        {canRetry ? (
          <Pressable android_disableSound
            accessibilityRole="button"
            accessibilityLabel="Retry transcription"
            disabled={busy}
            onPress={onRetry}
            style={[styles.button, styles.primary, { opacity: busy ? 0.45 : 1 }]}
          >
            <Text style={styles.primaryText}>{busy ? "Retrying…" : "Retry"}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#FFFFFF",
    borderColor: "#D9C3C6",
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 10,
    padding: 14,
  },
  errorCard: { borderColor: "#C2475F" },
  headerRow: { alignItems: "center", flexDirection: "row", gap: 6, marginBottom: 6 },
  label: { color: "#B3202A", flex: 1, fontSize: 13, fontWeight: "700", letterSpacing: 0.4 },
  countdown: { color: "#7A6568", fontSize: 12 },
  input: {
    color: "#231113",
    fontSize: 16,
    lineHeight: 22,
    maxHeight: 110,
    minHeight: 44,
    paddingVertical: 4,
    textAlignVertical: "top",
  },
  detail: { color: "#3A2325", fontSize: 14, lineHeight: 20 },
  reassure: { color: "#7A6568", fontSize: 12, marginTop: 4 },
  actions: { flexDirection: "row", gap: 8, justifyContent: "flex-end", marginTop: 10 },
  button: { alignItems: "center", borderRadius: 999, justifyContent: "center", minHeight: 40, paddingHorizontal: 18 },
  primary: { backgroundColor: "#A31621" },
  primaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  secondary: { backgroundColor: "#F9F8F5", borderColor: "#E6D3D3", borderWidth: 1 },
  secondaryText: { color: "#B3202A", fontSize: 14, fontWeight: "600" },
});
