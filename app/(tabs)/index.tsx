import { MaterialIcons } from "@expo/vector-icons";
import {
  RecordingPresets,
  createAudioPlayer,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import * as FileSystem from "expo-file-system/legacy";
import * as SecureStore from "expo-secure-store";
import * as Speech from "expo-speech";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { ChatList } from "@/components/chat-list";
import { DataPanel } from "@/components/data-panel";
import { ScreenContainer } from "@/components/screen-container";
import { TranscriptReview, VoiceErrorCard } from "@/components/voice-cards";
import { VoicePanel } from "@/components/voice-panel";
import { useColors } from "@/hooks/use-colors";
import { runAgentTurn } from "@/lib/agent-client";
import { HAS_BACKEND, NEED_KEY_MESSAGE, directAgentStep, directTranscribe, getDeviceKey } from "@/lib/direct";
import { defaultSettings, loadSettings, saveSettings, type DiabloSettings } from "@/lib/settings";
import { kv, loadMessages, saveMessages, selectMemoryLines } from "@/lib/storage";
import { trpc } from "@/lib/trpc";
import {
  errorMessage,
  logVoice,
  type VoiceStage,
} from "@/lib/voice/diagnostics";
import type { AgentStepResult, WireMessage } from "@/shared/agent-tools";
import { newId, type MessageKind, type MessageRole, type StoredMessage } from "@/shared/backup";
import { chunkForSpeech, parseVoiceCommand } from "@/shared/voice-commands";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type VoiceState = "idle" | "listening" | "processing" | "speaking" | "error";
type MenuItem = "workspace" | "model" | "voice" | "data" | "about";

const MAX_RECORD_SECONDS = 60;
const AUTO_SEND_SECONDS = 4;

const stateCopy: Record<VoiceState, { label: string; detail: string }> = {
  idle: { label: "Ready", detail: "Tap the microphone to start talking" },
  listening: { label: "Listening", detail: "Recording your voice now" },
  processing: {
    label: "Working",
    detail: "Transcribing and preparing your reply",
  },
  speaking: { label: "Speaking", detail: "Diablo is reading the reply aloud" },
  error: {
    label: "Voice issue",
    detail: "Nothing was sent. See the message below",
  },
};

const menuItems: {
  id: MenuItem;
  label: string;
  icon: "chat" | "tune" | "mic" | "storage" | "info";
}[] = [
  { id: "workspace", label: "Workspace", icon: "chat" },
  { id: "model", label: "Model & API", icon: "tune" },
  { id: "voice", label: "Voice settings", icon: "mic" },
  { id: "data", label: "Data & backup", icon: "storage" },
  { id: "about", label: "About Diablo", icon: "info" },
];

function toWireHistory(list: StoredMessage[]): WireMessage[] {
  return list
    .filter((m) => m.kind === "text" || m.kind === "voice")
    .slice(-24)
    .map((m) =>
      m.role === "user"
        ? { role: "user" as const, content: m.text }
        : { role: "assistant" as const, content: m.text },
    );
}

function friendlyError(message: string): string {
  return /network request failed|failed to fetch|networkerror|load failed/i.test(message)
    ? "Couldn't reach the Diablo backend. Check your connection and try again."
    : message;
}

function confirmWithUser(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      "Diablo needs your OK",
      message,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: "Confirm", style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export default function HomeScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const recorder = useAudioRecorder(RecordingPresets.LOW_QUALITY);
  const agentMutation = trpc.ai.agentStep.useMutation();
  const transcribeMutation = trpc.voice.transcribe.useMutation();

  const [hydrated, setHydrated] = useState(false);
  const [settings, setSettings] = useState<DiabloSettings>(defaultSettings);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedMenu, setSelectedMenu] = useState<MenuItem>("workspace");
  const [voicePanelOpen, setVoicePanelOpen] = useState(false);
  const [dataPanelOpen, setDataPanelOpen] = useState(false);
  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<StoredMessage[]>([]);
  const [agentBusy, setAgentBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [pending, setPending] = useState<{ text: string } | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [voiceError, setVoiceError] = useState<{ title: string; detail: string; canRetry: boolean } | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [apiSettingsOpen, setApiSettingsOpen] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [apiKeySaved, setApiKeySaved] = useState(false);
  const [apiMessage, setApiMessage] = useState("");

  const messagesRef = useRef<StoredMessage[]>([]);
  messagesRef.current = messages;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const lastSaved = useRef("[]");
  const lastRecordingUri = useRef<string | null>(null);
  const recordingStartedAt = useRef(0);
  const stoppingRef = useRef(false);
  const speakToken = useRef(0);
  const playerRef = useRef<ReturnType<typeof createAudioPlayer> | null>(null);

  const started = settings.onboarded;

  // --- Load persisted conversation and settings on launch -------------------
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [loadedSettings, loaded] = await Promise.all([loadSettings(kv), loadMessages(kv)]);
      if (cancelled) return;
      setSettings(loadedSettings);
      lastSaved.current = JSON.stringify(loaded.messages);
      const list = loaded.restoredFromBackup
        ? [
            ...loaded.messages,
            makeMessage(
              "assistant",
              "I restored your conversation from the last good copy because the main copy couldn't be read.",
              "system",
            ),
          ]
        : loaded.messages;
      setMessages(list);
      setHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void SecureStore.getItemAsync("openrouter_api_key")
      .then((key) => setApiKeySaved(Boolean(key)))
      .catch(() => setApiKeySaved(false));
  }, []);

  // --- Persist the conversation (debounced, and immediately when backgrounded)
  const persist = useCallback(async () => {
    const snapshot = messagesRef.current;
    const serialized = JSON.stringify(snapshot);
    if (serialized === lastSaved.current) return;
    try {
      const live = await saveMessages(kv, snapshot);
      const liveIds = new Set(live.map((m) => m.id));
      const archived = new Set(snapshot.filter((m) => !liveIds.has(m.id)).map((m) => m.id));
      lastSaved.current = JSON.stringify(live);
      if (archived.size) setMessages((cur) => cur.filter((m) => !archived.has(m.id)));
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => void persist(), 350);
    return () => clearTimeout(timer);
  }, [messages, hydrated, persist]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") void persist();
    });
    return () => sub.remove();
  }, [persist]);

  const reloadConversation = useCallback(async () => {
    const loaded = await loadMessages(kv);
    lastSaved.current = JSON.stringify(loaded.messages);
    setMessages(loaded.messages);
  }, []);

  const updateSettings = (next: DiabloSettings) => {
    setSettings(next);
    void saveSettings(kv, next);
  };

  // --- Derived UI state -------------------------------------------------------
  const isBusy = voiceState === "processing" || agentBusy || transcribeMutation.isPending;
  const isListening = voiceState === "listening";
  const canSend = Boolean(draft.trim()) && !isBusy;
  const currentState = stateCopy[voiceState];
  const statusDetail =
    voiceState === "processing" && progress ? progress : currentState.detail;

  const statusColor = useMemo(() => {
    if (voiceState === "listening") return colors.primary;
    if (voiceState === "processing") return colors.warning;
    if (voiceState === "error") return colors.error;
    return colors.success;
  }, [colors.error, colors.primary, colors.success, colors.warning, voiceState]);

  const addMessage = useCallback((role: MessageRole, text: string, kind: MessageKind = "text") => {
    const message = makeMessage(role, text, kind);
    setMessages((cur) => [...cur, message]);
    return message;
  }, []);

  // --- Speaking -----------------------------------------------------------------
  const stopSpeaking = useCallback(() => {
    speakToken.current += 1;
    Speech.stop();
    setVoiceState((s) => (s === "speaking" ? "idle" : s));
  }, []);

  const speak = useCallback((text: string) => {
    const chunks = chunkForSpeech(text);
    if (!chunks.length || !settingsRef.current.speakReplies) {
      setVoiceState("idle");
      return;
    }
    speakToken.current += 1;
    const token = speakToken.current;
    setVoiceState("speaking");
    const next = (i: number) => {
      if (token !== speakToken.current) return;
      if (i >= chunks.length) {
        setVoiceState("idle");
        return;
      }
      Speech.speak(chunks[i], {
        language: "en-US",
        rate: 0.95,
        pitch: 1.0,
        onDone: () => next(i + 1),
        onError: () => next(i + 1),
      });
    };
    next(0);
  }, []);

  const lastAssistantReply = () =>
    [...messagesRef.current]
      .reverse()
      .find((m) => m.role === "assistant" && m.kind === "text")?.text;

  const repeatLastReply = () => {
    const text = lastAssistantReply();
    if (text) speak(text);
  };

  useEffect(
    () => () => {
      speakToken.current += 1;
      Speech.stop();
      try {
        playerRef.current?.remove();
      } catch {
        // already released
      }
    },
    [],
  );

  // --- The agent turn -------------------------------------------------------------
  const runTurn = async (text: string, kind: "text" | "voice") => {
    stopSpeaking();
    const userMessage = addMessage("user", text, kind);
    setDraft("");
    setAgentBusy(true);
    setVoiceState("processing");
    setProgress("Thinking…");
    try {
      const memoryLines = await selectMemoryLines(kv, text).catch(() => [] as string[]);
      const result = await runAgentTurn({
        history: toWireHistory([...messagesRef.current, userMessage]),
        step: async (input) => {
          const key = await getDeviceKey();
          if (key) return directAgentStep(input, key);
          if (!HAS_BACKEND) throw new Error(NEED_KEY_MESSAGE);
          return (await agentMutation.mutateAsync(
            input as Parameters<typeof agentMutation.mutateAsync>[0],
          )) as AgentStepResult;
        },
        deviceContext: { kv, originMessageId: userMessage.id, confirm: confirmWithUser },
        memoryLines,
        onProgress: (p) => setProgress(p.phase === "tool" ? `${p.label}…` : "Thinking…"),
      });
      const traceMessages = result.trace
        .filter((t) => t.summary)
        .map((t) => makeMessage("assistant", t.summary, "tool"));
      const reply = makeMessage("assistant", result.text, "text");
      setMessages((cur) => [...cur, ...traceMessages, reply]);
      speak(result.text);
    } catch (error) {
      addMessage(
        "assistant",
        friendlyError(errorMessage(error, "Something went wrong. Please try again.")),
        "error",
      );
      setVoiceState("idle");
    } finally {
      setAgentBusy(false);
      setProgress(null);
    }
  };

  const sendCurrentInput = () => {
    const clean = draft.trim();
    if (!clean || isBusy) return;
    void runTurn(clean, "text");
  };

  // --- Voice: record -> transcribe -> review -> agent --------------------------------
  const discardRecording = async () => {
    const uri = lastRecordingUri.current;
    lastRecordingUri.current = null;
    if (uri) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
  };

  const showVoiceError = (title: string, detail: string, canRetry: boolean) => {
    setVoiceError({ title, detail, canRetry });
    setVoiceState("error");
  };

  const transcribeRecording = async (uri: string) => {
    setVoiceError(null);
    setVoiceState("processing");
    setProgress("Transcribing…");
    let stage: VoiceStage = "read";
    const t0 = Date.now();
    try {
      const base64 = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      logVoice({ stage: "read", ok: true, bytes: Math.floor((base64.length * 3) / 4) });
      stage = "transcribe";
      const key = await getDeviceKey();
      let rawText: string;
      if (key) {
        rawText = await directTranscribe(base64, key);
      } else if (HAS_BACKEND) {
        const result = await transcribeMutation.mutateAsync({
          audioBase64: base64,
          mimeType: "audio/m4a",
          language: "en",
        });
        rawText = result.text;
      } else {
        throw new Error(NEED_KEY_MESSAGE);
      }
      stage = "validate";
      const text = rawText.trim();
      if (!text) throw new Error("No words were detected in that recording.");
      logVoice({ stage: "transcribe", ok: true, ms: Date.now() - t0 });
      // Nothing is sent yet: the transcript is shown first so it can be corrected.
      setPending({ text });
      setCountdown(settingsRef.current.autoSendVoice ? AUTO_SEND_SECONDS : null);
      setVoiceState("idle");
    } catch (error) {
      const message = friendlyError(errorMessage(error, "Transcription failed."));
      logVoice({ stage, ok: false, reason: message, ms: Date.now() - t0 });
      showVoiceError(
        stage === "read" ? "Couldn't read the recording" : "Couldn't transcribe the recording",
        message,
        true,
      );
    } finally {
      setProgress(null);
    }
  };

  const stopRecording = async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    setVoiceState("processing");
    setProgress("Finishing the recording…");
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(
        () => undefined,
      );
      const uri = recorder.uri;
      if (!uri) throw new Error("No recording file was created. Check microphone permission.");
      const info = await FileSystem.getInfoAsync(uri);
      const size = info.exists && "size" in info ? Number(info.size) : 0;
      logVoice({ stage: "record", ok: size > 0, bytes: size, ms: Date.now() - recordingStartedAt.current });
      if (size < 2000) {
        throw new Error("That recording was too short to contain speech. Hold on a little longer before stopping.");
      }
      lastRecordingUri.current = uri;
      setRecordingSeconds(0);
      await transcribeRecording(uri);
    } catch (error) {
      const message = errorMessage(error, "The recording failed.");
      logVoice({ stage: "record", ok: false, reason: message });
      setRecordingSeconds(0);
      showVoiceError("Recording problem", message, false);
    } finally {
      stoppingRef.current = false;
      setProgress(null);
    }
  };

  const startRecording = async () => {
    if (isBusy) return;
    stopSpeaking(); // speaking can always be interrupted by talking
    setVoiceError(null);
    setPending(null);
    setCountdown(null);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        logVoice({ stage: "permission", ok: false, reason: "microphone permission denied" });
        showVoiceError(
          "Microphone blocked",
          "Diablo needs microphone permission. Allow it in Android Settings > Apps > Diablo > Permissions, then try again.",
          false,
        );
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      recordingStartedAt.current = Date.now();
      setRecordingSeconds(0);
      setVoiceState("listening");
    } catch (error) {
      const message = errorMessage(error, "The microphone could not start.");
      logVoice({ stage: "record", ok: false, reason: message });
      showVoiceError("Couldn't start recording", message, false);
    }
  };

  const toggleListening = () => {
    if (isListening) void stopRecording();
    else void startRecording();
  };

  useEffect(() => {
    if (voiceState !== "listening") return;
    const timer = setInterval(() => setRecordingSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [voiceState]);

  useEffect(() => {
    if (voiceState === "listening" && recordingSeconds >= MAX_RECORD_SECONDS) void stopRecording();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordingSeconds, voiceState]);

  const submitPending = async () => {
    if (!pending) return;
    const text = pending.text.trim();
    if (!text) return;
    setPending(null);
    setCountdown(null);
    void discardRecording();
    logVoice({ stage: "send", ok: true });
    const command = parseVoiceCommand(text);
    if (command === "stop") {
      stopSpeaking();
      addMessage("user", text, "voice");
      addMessage("assistant", "Okay, stopped.");
      return;
    }
    if (command === "repeat") {
      addMessage("user", text, "voice");
      const last = lastAssistantReply();
      if (last) speak(last);
      else addMessage("assistant", "I haven't said anything yet.");
      return;
    }
    await runTurn(text, "voice");
  };

  useEffect(() => {
    if (!pending || countdown === null) return;
    if (countdown <= 0) {
      void submitPending();
      return;
    }
    const timer = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, countdown]);

  const discardPending = () => {
    setPending(null);
    setCountdown(null);
    void discardRecording();
  };

  const replayRecording = () => {
    const uri = lastRecordingUri.current;
    if (!uri) return;
    try {
      playerRef.current?.remove();
      const player = createAudioPlayer({ uri });
      playerRef.current = player;
      player.play();
    } catch {
      setVoiceError((e) => (e ? { ...e, detail: `${e.detail} (The recording couldn't be played back.)` } : e));
    }
  };

  const dismissVoiceError = () => {
    setVoiceError(null);
    setVoiceState("idle");
    void discardRecording();
  };

  // --- Settings panels ---------------------------------------------------------------
  const saveApiKey = async () => {
    const cleanKey = apiKeyDraft.trim();
    if (!cleanKey) {
      setApiMessage("Paste an OpenRouter key before saving.");
      return;
    }
    try {
      await SecureStore.setItemAsync("openrouter_api_key", cleanKey);
      setApiKeySaved(true);
      setApiKeyDraft("");
      setApiMessage("Saved securely on this phone. Diablo now talks to OpenRouter directly; no server is needed.");
    } catch {
      setApiMessage("This device could not save the key securely. Try again.");
    }
  };

  const removeApiKey = async () => {
    await SecureStore.deleteItemAsync("openrouter_api_key").catch(() => undefined);
    setApiKeySaved(false);
    setApiKeyDraft("");
    setApiMessage("The saved key was removed from this phone.");
  };

  const selectMenuItem = (item: MenuItem) => {
    setSelectedMenu(item);
    setMenuOpen(false);
    if (item === "model") {
      setApiMessage("");
      setApiSettingsOpen(true);
    } else if (item === "voice") {
      setVoicePanelOpen(true);
    } else if (item === "data") {
      setDataPanelOpen(true);
    } else if (item === "about") {
      Alert.alert(
        "About Diablo",
        "A voice-first Android agent. Your conversation, notes, tasks and memories stay on this phone. Replies come from OpenRouter through Diablo's backend.",
      );
    }
  };

  if (!hydrated) {
    return (
      <ScreenContainer
        edges={["top", "left", "right", "bottom"]}
        safeAreaClassName="bg-[#0B0710]"
        containerClassName="bg-[#0B0710]"
      >
        <View className="flex-1" />
      </ScreenContainer>
    );
  }

  if (!started) {
    return (
      <ScreenContainer
        edges={["top", "left", "right", "bottom"]}
        safeAreaClassName="bg-[#0B0710]"
        containerClassName="bg-[#0B0710]"
      >
        <View className="flex-1 justify-between px-6 pb-8 pt-12">
          <View>
            <View className="mb-10 flex-row items-center gap-3">
              <View className="h-3 w-3 rounded-full bg-[#7C2D9E]" />
              <Text className="text-sm font-semibold uppercase tracking-[2px] text-[#C084FC]">
                Diablo
              </Text>
            </View>

            <Text className="max-w-sm text-5xl font-bold leading-[58px] text-[#F6EEFF]">
              Talk to your agent.
            </Text>
            <Text className="mt-5 max-w-sm text-lg leading-7 text-[#B9A6C9]">
              A capable assistant designed around your voice, with text as a
              quiet backup.
            </Text>
          </View>

          <View>
            <View className="mb-8 rounded-[28px] border border-[#3B244A] bg-[#15101D] p-5">
              <View className="mb-4 flex-row items-center justify-between">
                <Text className="text-base font-semibold text-[#F6EEFF]">
                  Ready when you are
                </Text>
                <View className="flex-row items-center gap-2">
                  <View className="h-2.5 w-2.5 rounded-full bg-[#64D28A]" />
                  <Text className="text-sm font-medium text-[#4D7C0F]">
                    Online
                  </Text>
                </View>
              </View>
              <Text className="text-base leading-6 text-[#9F8FB3]">
                Start the workspace to test the voice-first conversation flow.
              </Text>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Get Started"
              onPress={() => updateSettings({ ...settings, onboarded: true })}
              style={styles.onboardingButton}
            >
              <Text className="text-lg font-bold text-white">Get Started</Text>
            </Pressable>
          </View>
        </View>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer
      edges={["top", "left", "right", "bottom"]}
      safeAreaClassName="bg-[#0B0710]"
      containerClassName="bg-[#0B0710]"
    >
      <KeyboardAvoidingView
        className="flex-1"
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === "android" ? 12 : 0}
      >
        <View className="flex-1 px-5 pt-4">
          <View className="mb-4 flex-row items-center justify-between">
            <View className="flex-row items-center gap-3">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open menu"
                onPress={() => setMenuOpen(true)}
                style={styles.iconButton}
              >
                <MaterialIcons name="menu" size={24} color="#C084FC" />
              </Pressable>
              <View>
                <Text className="text-sm font-semibold uppercase tracking-[2px] text-[#A855F7]">
                  Diablo
                </Text>
                <Text className="mt-1 text-2xl font-bold text-[#F6EEFF]">
                  Your workspace
                </Text>
              </View>
            </View>
            {/* Never a clear-chat control: stops speech, or repeats the last reply. */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                voiceState === "speaking" ? "Stop Diablo speaking" : "Repeat last reply"
              }
              onPress={() => {
                if (voiceState === "speaking") stopSpeaking();
                else repeatLastReply();
              }}
              style={styles.iconButton}
            >
              <MaterialIcons
                name={voiceState === "speaking" ? "stop" : "volume-up"}
                size={22}
                color="#C084FC"
              />
            </Pressable>
          </View>

          <View className="mb-4 flex-row items-center rounded-full border border-[#3B244A] bg-[#15101D] px-4 py-2.5">
            <View
              className="mr-2.5 h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: statusColor }}
            />
            <Text className="font-semibold text-[#EBDCF7]">
              {isListening ? `Listening ${recordingSeconds}s` : currentState.label}
            </Text>
            <Text className="ml-2 flex-1 text-sm text-[#9F8FB3]" numberOfLines={1}>
              {statusDetail}
            </Text>
          </View>

          <ChatList
            messages={messages}
            emptyState={
              <View className="max-w-[88%] self-start rounded-3xl rounded-bl-md border border-[#3B244A] bg-[#15101D] px-4 py-3.5">
                <Text className="text-base leading-6 text-[#F0E7FA]">
                  {apiKeySaved || HAS_BACKEND
                    ? "I’m ready when you are. Start with your voice, or type a message below."
                    : "Welcome. First, open the menu, choose Model & API and save your OpenRouter key. Then talk to me or type below."}
                </Text>
              </View>
            }
          >
            {progress ? (
              <View className="self-start px-2">
                <Text className="text-sm italic text-[#9F8FB3]">{progress}</Text>
              </View>
            ) : null}
          </ChatList>

          {saveFailed ? (
            <Text className="mb-2 text-xs text-[#F4B4C4]">
              Couldn’t save your conversation to this phone. Free up storage; I’ll keep trying.
            </Text>
          ) : null}

          {pending ? (
            <TranscriptReview
              transcript={pending.text}
              onChange={(text) => setPending({ text })}
              onSend={() => void submitPending()}
              onDiscard={discardPending}
              secondsLeft={countdown}
              onEditStart={() => setCountdown(null)}
            />
          ) : null}

          {voiceError ? (
            <VoiceErrorCard
              title={voiceError.title}
              detail={voiceError.detail}
              busy={voiceState === "processing"}
              canRetry={voiceError.canRetry && Boolean(lastRecordingUri.current)}
              canReplay={Boolean(lastRecordingUri.current)}
              onRetry={() => lastRecordingUri.current && void transcribeRecording(lastRecordingUri.current)}
              onReplay={replayRecording}
              onDismiss={dismissVoiceError}
            />
          ) : null}

          <View className="items-center pb-3 pt-2">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isListening ? "Stop recording" : "Start recording"}
              onPress={toggleListening}
              style={[styles.voiceButton, isListening && styles.voiceButtonListening]}
            >
              <MaterialIcons name={isListening ? "stop" : "mic"} size={38} color="#FFFFFF" />
            </Pressable>
            <Text className="mt-2 text-sm font-semibold text-[#C084FC]">
              {isListening ? "Tap to stop recording" : "Tap to record your voice"}
            </Text>
          </View>

          <View
            className="mb-0 flex-row items-center gap-2 rounded-2xl border border-[#3B244A] bg-[#15101D] px-3 py-2"
            style={{ marginBottom: Math.max(insets.bottom, 24) }}
          >
            <TextInput
              accessibilityLabel="Message"
              className="min-h-11 flex-1 px-2 text-base text-[#F6EEFF]"
              editable={!isBusy}
              multiline
              onChangeText={setDraft}
              onSubmitEditing={sendCurrentInput}
              placeholder="Or type a message"
              placeholderTextColor="#89779A"
              returnKeyType="send"
              style={{ maxHeight: 96, textAlignVertical: "top" }}
              value={draft}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send message"
              disabled={!canSend}
              onPress={sendCurrentInput}
              style={[styles.sendButton, { opacity: canSend ? 1 : 0.45 }]}
            >
              <MaterialIcons name="arrow-upward" size={22} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>

        {menuOpen ? (
          <View style={StyleSheet.absoluteFill}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close menu"
              onPress={() => setMenuOpen(false)}
              style={styles.menuBackdrop}
            />
            <View style={styles.menuPanel}>
              <View className="mb-8 flex-row items-center justify-between">
                <View>
                  <Text className="text-sm font-semibold uppercase tracking-[2px] text-[#A855F7]">
                    Diablo
                  </Text>
                  <Text className="mt-1 text-2xl font-bold text-[#F6EEFF]">
                    Menu
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close menu"
                  onPress={() => setMenuOpen(false)}
                  style={styles.closeButton}
                >
                  <MaterialIcons name="close" size={22} color="#C084FC" />
                </Pressable>
              </View>

              {menuItems.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  onPress={() => selectMenuItem(item.id)}
                  style={[
                    styles.menuItem,
                    selectedMenu === item.id && styles.menuItemSelected,
                  ]}
                >
                  <MaterialIcons name={item.icon} size={22} color="#A855F7" />
                  <Text className="ml-3 flex-1 text-base font-semibold text-[#F0E7FA]">
                    {item.label}
                  </Text>
                  {selectedMenu === item.id ? (
                    <MaterialIcons name="check" size={20} color="#64D28A" />
                  ) : null}
                </Pressable>
              ))}

              <Text className="mt-8 text-sm leading-5 text-[#9A8AA9]">
                Use this menu to move between your workspace, model connection,
                and voice controls as they are added.
              </Text>
            </View>
          </View>
        ) : null}

        {apiSettingsOpen ? (
          <View style={StyleSheet.absoluteFill}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close API settings"
              onPress={() => setApiSettingsOpen(false)}
              style={styles.menuBackdrop}
            />
            <View style={styles.apiPanel}>
              <View className="mb-6 flex-row items-center justify-between">
                <View>
                  <Text className="text-sm font-semibold uppercase tracking-[2px] text-[#A855F7]">
                    Model & API
                  </Text>
                  <Text className="mt-1 text-2xl font-bold text-[#F6EEFF]">
                    OpenRouter
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close API settings"
                  onPress={() => setApiSettingsOpen(false)}
                  style={styles.closeButton}
                >
                  <MaterialIcons name="close" size={22} color="#C084FC" />
                </Pressable>
              </View>

              <Text className="mb-3 text-base leading-6 text-[#B9A6C9]">
                Paste your OpenRouter key. It is stored in this phone&apos;s
                secure storage and is used for chat, tools and voice
                transcription. It is never shown again or sent anywhere except
                OpenRouter.
              </Text>
              <TextInput
                accessibilityLabel="OpenRouter API key"
                autoCapitalize="none"
                autoCorrect={false}
                className="mb-3 rounded-2xl border border-[#3B244A] bg-[#0B0710] px-4 py-3 text-base text-[#F6EEFF]"
                onChangeText={setApiKeyDraft}
                placeholder={
                  apiKeySaved
                    ? "Key saved — enter a replacement"
                    : "sk-or-v1-..."
                }
                placeholderTextColor="#89779A"
                secureTextEntry
                value={apiKeyDraft}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save OpenRouter API key"
                onPress={() => void saveApiKey()}
                style={styles.onboardingButton}
              >
                <Text className="text-base font-bold text-white">
                  Save API key
                </Text>
              </Pressable>
              {apiKeySaved ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Remove saved API key"
                  onPress={() => void removeApiKey()}
                  style={styles.removeKeyButton}
                >
                  <Text className="text-sm font-semibold text-[#A855F7]">
                    Remove saved key
                  </Text>
                </Pressable>
              ) : null}
              {apiMessage ? (
                <Text className="mt-4 text-sm leading-5 text-[#4D7C0F]">
                  {apiMessage}
                </Text>
              ) : null}
              <Text className="mt-6 text-xs leading-5 text-[#9A8AA9]">
                Text and voice messages go straight from this phone to
                OpenRouter. Recorded speech is transcribed first, then Diablo
                reads the reply aloud.
              </Text>
            </View>
          </View>
        ) : null}
        {voicePanelOpen ? (
          <VoicePanel
            directMode={apiKeySaved}
            settings={settings}
            onChange={updateSettings}
            onClose={() => setVoicePanelOpen(false)}
          />
        ) : null}

        {dataPanelOpen ? (
          <DataPanel
            onClose={() => setDataPanelOpen(false)}
            onConversationChanged={() => void reloadConversation()}
          />
        ) : null}
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

function makeMessage(role: MessageRole, text: string, kind: MessageKind): StoredMessage {
  return {
    id: newId(kind === "voice" ? "voice" : role === "user" ? "user" : "assistant"),
    role,
    text,
    createdAt: new Date().toISOString(),
    kind,
  };
}

const styles = StyleSheet.create({
  onboardingButton: {
    alignItems: "center",
    backgroundColor: "#7C2D9E",
    borderRadius: 999,
    paddingHorizontal: 24,
    paddingVertical: 16,
  },
  iconButton: {
    alignItems: "center",
    backgroundColor: "#15101D",
    borderColor: "#3B244A",
    borderRadius: 999,
    borderWidth: 1,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  closeButton: {
    alignItems: "center",
    backgroundColor: "#0B0710",
    borderRadius: 999,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  voiceButton: {
    alignItems: "center",
    backgroundColor: "#7C2D9E",
    borderColor: "#2A1738",
    borderRadius: 999,
    borderWidth: 8,
    elevation: 2,
    height: 92,
    justifyContent: "center",
    shadowColor: "#C084FC",
    shadowOpacity: 0.12,
    shadowRadius: 6,
    width: 92,
  },
  voiceButtonListening: {
    backgroundColor: "#A855F7",
  },
  sendButton: {
    alignItems: "center",
    backgroundColor: "#7C2D9E",
    borderRadius: 999,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  menuBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(43, 33, 24, 0.34)",
  },
  menuPanel: {
    backgroundColor: "#15101D",
    borderBottomRightRadius: 28,
    borderTopRightRadius: 28,
    elevation: 12,
    height: "100%",
    paddingHorizontal: 22,
    paddingTop: 28,
    shadowColor: "#F6EEFF",
    shadowOpacity: 0.18,
    shadowRadius: 18,
    width: "82%",
  },
  apiPanel: {
    backgroundColor: "#15101D",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    bottom: 0,
    elevation: 14,
    left: 0,
    padding: 22,
    paddingBottom: 32,
    position: "absolute",
    right: 0,
    shadowColor: "#F6EEFF",
    shadowOpacity: 0.18,
    shadowRadius: 18,
  },
  removeKeyButton: {
    alignItems: "center",
    paddingVertical: 14,
  },
  menuItem: {
    alignItems: "center",
    borderRadius: 18,
    flexDirection: "row",
    marginBottom: 8,
    minHeight: 58,
    paddingHorizontal: 16,
  },
  menuItemSelected: {
    backgroundColor: "#0B0710",
  },
});
