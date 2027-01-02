import { calm } from "@/lib/calm";
import { MaterialIcons } from "@expo/vector-icons";
import { appAlert } from "@/lib/app-alert";
import {
  RecordingPresets,
  createAudioPlayer,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import * as FileSystem from "expo-file-system/legacy";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import * as Speech from "expo-speech";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, BackHandler, Keyboard, KeyboardAvoidingView, Platform, ScrollView, Share, StyleSheet, Text, TextInput, ToastAndroid, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { ChatList } from "@/components/chat-list";
import { KeyLinks } from "@/components/key-links";
import Constants from "expo-constants";
import { copyText } from "@/lib/clipboard";
import { recentVoiceDiagnostics } from "@/lib/voice/diagnostics";
import { AlarmScreen } from "@/components/alarm-screen";
import { runOffline, runPhone, OFFLINE_HINT } from "@/lib/offline-agent";
import { recordLearning, tryShortcut } from "@/lib/learned";
import { brainAnswer, brainFeedback, brainLearn, takeCheckable } from "@/lib/brain";
import { ritual } from "@/lib/creator";
import { applyCorrection, loadLessons } from "@/lib/corrections";
import { loadLast, setSaid } from "@/lib/last-alarm";
import { parseCorrection } from "@/shared/corrections";
import { lessonLines } from "@/shared/lessons";
import { bugReport, clearFindings, runSelfReview } from "@/lib/self-review";
import { onAnnounce } from "@/lib/announce";
import { clearLog } from "@/lib/activity-guard";
import { recipeReply } from "@/lib/recipes";
import { noteSkillRun, skillCommand } from "@/lib/taught-skills";
import { p2pCommand } from "@/lib/p2p";
import { scorecardReply } from "@/lib/claude-watch";
import { webReply } from "@/lib/web-skills";
import { selfTestReply } from "@/lib/selftest";
import { scoreAnswer } from "@/lib/score";
import { evidenceMemoryLines } from "@/lib/evidence";
import { findSolved } from "@/lib/solved";
import { cutOffReply, isCutOffComplaint } from "@/shared/cutoff";
import { tidyReply, weeklyTidyAsk } from "@/lib/backup-tidy";
import { lessonsReply } from "@/lib/lessons-chat";
import { storageHealth } from "@/lib/storage-health";
import { isStorageQuestion } from "@/shared/storage-health";
import { runThink, thinkSettingAnswer, thinkWanted } from "@/lib/think";
import { hardAnswer, maybeWeeklyHard, startHardTest } from "@/lib/hard-bench";
import { isHardScoreCommand, isHardTestCommand } from "@/shared/hard-bench";
import { isScoreCommand } from "@/shared/score-command";
import { dailyMode, dueSummary, setDailyMode, summaryFor } from "@/lib/daily-report";
import { dueIssues, issuesFor } from "@/lib/issues-report";
import { setScreen } from "@/lib/screen";
import { parseIssuesCommand } from "@/shared/issues-report";
import { ASK_LINE, ASK_SECONDS, modeConfirmation, parseDailyCommand, parseReadAnswer } from "@/shared/daily-report";
import { fixRefusal } from "@/lib/refusal-guard";
import { checkedAnswer } from "@/lib/self-check";
import { markTurn, noteFeedback } from "@/lib/outcomes";
import { endJob, jobOffer, reopenJob, startJob, stepDone } from "@/lib/jobs";
import { finishText, isResumeJob, isStopJob, planJob, planText, resumable } from "@/shared/planner";
import { signal } from "@/shared/outcomes";
import { isSelfTestCommand } from "@/shared/selftest";
import { clearWords, parseClearCommand } from "@/shared/activity-log";
import { reportFindings } from "@/lib/reports";
import { reviewCommand } from "@/shared/self-review";
import { anticipate } from "@/lib/anticipate";
import { activityReply, materialLines, searchReply } from "@/lib/material";
import { noteUsed, usualLines } from "@/lib/screen-use";
import { confirmHabit, habitOffer, nextStepOffer, noteSaid } from "@/lib/brain-habits";
import { answerSkillIdea, skillIdea } from "@/lib/skill-ideas";
import { learnPersonal, personalAnswer, personalLines, recallPersonal } from "@/lib/brain-personal";
import { routineCommand, routineOffer } from "@/lib/brain-routines";
import { lastProvider } from "@/lib/direct";
import { appendTranscript, earlierUserMessage, historyFor } from "@/shared/retry";
import { cacheAnswer, cachedAnswer, dropPendingQuestion, enqueueQuestion, isOnline, pendingCount, restorePending, takePending } from "@/lib/pending";
import { refreshRates } from "@/lib/currency";
import { ScoutPanel } from "@/components/scout-panel";
import { UniversalSearch } from "@/components/universal-search";
import { ingestScoutFindings, syncScoutTasks } from "@/lib/scout";
import { syncDigestKey } from "@/lib/scout-digest";
import { scoutStatus } from "@/lib/scout";
import { isClockKind, type Understood } from "@/shared/intent";
import { fuseWithAI, noteCorrection, understandLocal } from "@/lib/intent";
import { LOCAL_FIRST, parseOffline, parsePhone, type OfflineCommand, type PhoneCommand } from "@/shared/offline";
import { LIFT, LOOK } from "@/constants/look";
import { chatFolder, saveToday } from "@/lib/chat-folder";
import { buildHistory } from "@/shared/history";
import { attachmentNote, type Attachment } from "@/shared/attachments";
import { attachFromPhone, pickDocuments, pickImage, PickError } from "@/lib/attachments-pick";
import { ActivityPanel } from "@/components/activity-panel";
import { DataMeterPanel } from "@/components/data-meter-panel";
import { DevicesPanel } from "@/components/devices-panel";
import { dataReply, ensureMeter, meterTapped } from "@/lib/data-meter";
import { drainNativeLog } from "@/lib/native-log";
import { ensureBackgroundBackup } from "@/lib/background-backup";
import { DocViewer } from "@/components/doc-viewer";
import { FileViewer, type ViewItem } from "@/components/file-viewer";
import { docKind } from "@/shared/docs";
import { kindOf } from "@/shared/files";
import { openItem, trashItem } from "@/lib/files-api";
import { loadPins, togglePinned } from "@/lib/pins";
import { ChatSuggestions } from "@/components/chat-suggestions";
import { AskModeSheet } from "@/components/ask-mode-sheet";
import { ASK_MODES, modeProvider, modeSteps, type AskMode } from "@/shared/ask-mode";
import { documentPages } from "@/lib/doc-actions";
import { docChatNote, pagesForQuestion, type DocPage } from "@/shared/doc-chat";
import { ChatsPanel } from "@/components/chats-panel";
import { MessageActionsSheet } from "@/components/message-actions-sheet";
import { minutesToMorning, plainText, titleFrom, type MessageAction } from "@/shared/message-actions";
import { InfoPanel } from "@/components/info-panel";
import { InboxPanel } from "@/components/inbox-panel";
import { AttachSheet } from "@/components/attach-sheet";
import type { AttachChoice } from "@/shared/attach-choices";
import { PdfMakerPanel } from "@/components/pdf-maker-panel";
import { SharePanel } from "@/components/share-panel";
import { attachFile } from "@/lib/note-attachments";
import { kindOf as attKindOf } from "@/shared/note-attachments";
import { attachmentFromShared, cleanSharedFiles, onShareReceived, takeShare } from "@/lib/share-intake";
import { playQueue } from "@/lib/music";
import { runNoteImport } from "@/lib/note-import";
import { routeOpened } from "@/shared/share";
import { followUp } from "@/lib/conversation";
import { parseCheckThat } from "@/shared/confidence";
import { aloneReply, noteAI, noteTurn } from "@/lib/alone";
import { isAloneQuestion } from "@/shared/alone";
import { everythingAbout } from "@/lib/everything";
import { parseEverything } from "@/shared/everything";
import { isImage, isPdf, linkIn, noteFromShare, picksDeviceFirst, taskTitleFromShare, type ShareAction, type SharePayload } from "@/shared/share";
import { setPdfMakerOpener } from "@/lib/pdf-maker-events";
import { LinkPanel } from "@/components/link-panel";
import { QuickSend } from "@/components/quick-send";
import { askReconnect } from "@/lib/reconnect-flow";
import { aboutLinesFor } from "@/shared/features";
import { ensureLink, expandForSend, getConfig as getLinkConfig, hasLink, onKeyRequest, onPcCommand, onReconnect, onUpdateOffer, retryQueued, pullInbox as pullLinkInbox, syncPcSnapshot, takeTileRequest } from "@/lib/link";
import { findApp, launchApp } from "@/lib/phone-actions";
import { fileSizeOf } from "@/lib/link-extras";
import { OFFERS_KEY, PhoneStrip, loadUsed, markUsed, useChatState } from "@/components/phone-strip";
import { phoneCommand, pickExamples } from "@/shared/chat-offers";
import { onNotesChanged } from "@/lib/notes-events";
import { PeoplePanel } from "@/components/people-panel";
import { Sheet, SheetGroup, SheetRow } from "@/components/sheet";
import { SavedVideosPanel } from "@/components/saved-videos-panel";
import { DeviceNotesPanel } from "@/components/device-notes-panel";
import { FilesPanel } from "@/components/files-panel";
import { SecurityPanel } from "@/components/security-panel";
import { NotesPanel } from "@/components/notes-panel";
import { startNotesAutoSync } from "@/lib/notes-autosync";
import { confirmSafely } from "@/lib/confirm";
import { guardTurn } from "@/lib/turn-guard";
import { compareVersions } from "@/shared/whats-new";
import { RELEASES, TESTER_GUIDE, releaseSections, releasesSince, type Release } from "@/shared/whats-new";
import { startResearchPersistence } from "@/lib/research/persist";
import { startReportPersistence } from "@/lib/report/store";
import { AlarmsPanel } from "@/components/alarms-panel";
import { logActivity, recordActivity } from "@/lib/activity";
import { reportReady } from "@/lib/safety";
import { DataPanel } from "@/components/data-panel";
import { createAlarm, finishAlarm, loadAlarms, pruneOldAlarms } from "@/lib/alarm-store";
import { ensureAlarmChannel, alarmScheduler, silenceAlarm } from "@/lib/alarm-scheduler";
import { nativeAlarm, refreshNativeLines, setAlarmSettingsProvider } from "@/lib/alarm-native";
import type { AlarmItem } from "@/shared/alarms";
import { ScreenContainer } from "@/components/screen-container";
import { TranscriptReview, VoiceErrorCard } from "@/components/voice-cards";
import { VoicePanel } from "@/components/voice-panel";
import { nativeSttAvailable, startNativeStt, type NativeSession } from "@/lib/native-stt";
import { useColors } from "@/hooks/use-colors";
import { runAgentTurn } from "@/lib/agent-client";
import { HAS_BACKEND, NEED_KEY_MESSAGE, directStep, directTranscribe } from "@/lib/direct";
import { configuredProviders } from "@/lib/providers-store";
import { PROVIDERS, type ProviderId } from "@/shared/providers";
import { ProvidersPanel } from "@/components/providers-panel";
import { SkillsPanel } from "@/components/skills-panel";
import { GooglePanel } from "@/components/google-panel";
import { BuilderPanel } from "@/components/builder-panel";
import { BrowserPanel } from "@/components/browser-panel";
import { browser } from "@/lib/browser/controller";
import { HOME_URL } from "@/shared/browser";
import { allowedToolsFor, skillPrompt } from "@/shared/skills";
import { defaultSettings, loadSettings, saveSettings, type DiabloSettings } from "@/lib/settings";
import { narrationPlan } from "@/shared/narration";
import { turnSteps } from "@/shared/effort";
import { MenuIcon } from "@/components/art-icons";
import { TextSizeSheet } from "@/components/text-size-sheet";
import { EffortSheet } from "@/components/effort-sheet";
import { addNote, addTask, archiveCount, kv, loadArchiveChunk, loadMessages, loadNotes, saveMessages, selectMemoryLines } from "@/lib/storage";
import { trpc } from "@/lib/trpc";
import {
  errorMessage,
  logVoice,
  type VoiceStage,
} from "@/lib/voice/diagnostics";
import type { AgentStepResult, WireMessage } from "@/shared/agent-tools";
import { newId, type MessageKind, type MessageRole, type StoredMessage } from "@/shared/backup";
import { chunkForSpeechFast, parseVoiceCommand } from "@/shared/voice-commands";
import { primeDirectiveLine } from "@/shared/prime-directive";
import { instructionLine } from "@/shared/instructions";
import { WELCOME_TIPS } from "@/shared/welcome";
import { lockEnabled } from "@/lib/app-lock";
import { needsLock } from "@/shared/app-lock";
import { LockScreen } from "@/components/lock-screen";
import { onShortcut, takeShortcut, type ShortcutKind } from "@/lib/shortcut";
import { wantsFilesScreen } from "@/shared/files";
import { wantsPdfMaker } from "@/shared/pdf-maker";
import { SpeechQueue, type SpeechEngine } from "@/shared/speech-queue";
import { parseReaderCommand } from "@/shared/reader";
import { dress, greeting, parseStyleCommand, personaPromptLines, styleConfirmation, voiceSettings, waitingLine } from "@/shared/persona";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type VoiceState = "idle" | "listening" | "processing" | "speaking" | "error";
type MenuItem = "builder" | "datause" | "wifidevices" | "security" | "chats" | "search" | "scout" | "effort" | "textsize" | "inbox" | "notes" | "files" | "devnotes" | "videos" | "people" | "saved" | "display" | "whatsnew" | "guide" | "workspace" | "model" | "skills" | "browser" | "devices" | "google" | "voice" | "alarms" | "activity" | "data" | "about";

const COMPOSER_MAX = 180;
const MAX_RECORD_SECONDS = 1200; // 20 minutes: only the size of the upload needs a stop
const AUTO_SEND_SECONDS = 15;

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

const TILE_MENU: MenuItem[] = ["files", "search", "notes", "inbox"];
const MENU_GROUPS: { title: string; ids: MenuItem[] }[] = [
  { title: "Phone", ids: ["chats", "workspace", "browser", "devices", "alarms", "saved", "people"] },
  { title: "Settings", ids: ["model", "skills", "voice", "display", "security", "data", "datause", "wifidevices", "builder"] },
  { title: "Help", ids: ["activity", "whatsnew", "about"] },
];

const menuItems: {
  id: MenuItem;
  label: string;
  icon: React.ComponentProps<typeof MaterialIcons>["name"];
}[] = [
  { id: "files", label: "Files", icon: "folder" },
  { id: "search", label: "Search", icon: "search" },
  { id: "notes", label: "Notes", icon: "sticky-note-2" },
  { id: "inbox", label: "Tasks", icon: "checklist" },
  { id: "chats", label: "Chats", icon: "forum" },
  { id: "workspace", label: "Workspace", icon: "chat" },
  { id: "browser", label: "Browser", icon: "public" },
  { id: "devices", label: "Devices", icon: "devices" },
  { id: "alarms", label: "Alarms", icon: "alarm" },
  { id: "saved", label: "Saved", icon: "bookmark-border" },
  { id: "people", label: "People", icon: "contacts" },
  { id: "display", label: "Display", icon: "text-fields" },
  { id: "model", label: "Model", icon: "tune" },
  { id: "skills", label: "Skills", icon: "extension" },
  { id: "voice", label: "Voice", icon: "mic" },
  { id: "security", label: "Security", icon: "verified-user" },
  { id: "data", label: "Data", icon: "storage" },
  { id: "datause", label: "Data use", icon: "network-check" },
  { id: "wifidevices", label: "Wi-Fi devices", icon: "wifi" },
  { id: "builder", label: "Builder", icon: "construction" },
  { id: "activity", label: "Activity", icon: "history" },
  { id: "whatsnew", label: "What's new", icon: "auto-awesome" },
  { id: "about", label: "About", icon: "info" },
];

function toWireHistory(list: StoredMessage[]): WireMessage[] {
  return buildHistory(list);
}

function friendlyError(message: string): string {
  return /network request failed|failed to fetch|networkerror|load failed/i.test(message)
    ? "Couldn't reach the Diablo backend. Check your connection and try again."
    : message;
}

function confirmWithUser(message: string): Promise<boolean> {
  return confirmSafely(message, {
    show: (m) =>
      new Promise((resolve) => {
        appAlert(
          "Diablo needs your OK",
          m,
          [
            { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
            { text: "Confirm", style: "destructive", onPress: () => resolve(true) },
          ],
          { cancelable: true, onDismiss: () => resolve(false) },
        );
      }),
    isActive: () => AppState.currentState === "active",
    onceActive: (cb) => {
      const sub = AppState.addEventListener("change", (st) => {
        if (st === "active") {
          sub.remove();
          cb();
        }
      });
      return () => sub.remove();
    },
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
  const [effortOpen, setEffortOpen] = useState(false);
  const [sizeOpen, setSizeOpen] = useState(false);
  const [scoutOpen, setScoutOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [secretTyping, setSecretTyping] = useState(false);
  const [dataPanelOpen, setDataPanelOpen] = useState(false);
  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<StoredMessage[]>([]);
  // Older messages are kept safe in permanent chunks; only the recent part is live. "Earlier messages" brings older batches back into view.
  const [older, setOlder] = useState<StoredMessage[]>([]);
  const [nextOlder, setNextOlder] = useState(-1);
  const [agentBusy, setAgentBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [pending, setPending] = useState<{ text: string } | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [voiceError, setVoiceError] = useState<{ title: string; detail: string; canRetry: boolean } | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [providersOpen, setProvidersOpen] = useState(false);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [googleOpen, setGoogleOpen] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [alarmsOpen, setAlarmsOpen] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const attachmentsRef = useRef<Attachment[]>([]);
  attachmentsRef.current = attachments;
  const [conversation, setConversation] = useState(false);
  const conversationRef = useRef(false);
  conversationRef.current = conversation;
  const missedTurns = useRef(0);
  const [convTick, setConvTick] = useState(0);
  const [activityOpen, setActivityOpen] = useState(false);
  const [meterOpen, setMeterOpen] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  useEffect(() => {
    ensureMeter();
    void ensureBackgroundBackup();
    void drainNativeLog();
    const askTidy = () => { void weeklyTidyAsk().then((q) => { if (q) setMessages((cur) => [...cur, makeMessage("assistant", q, "text")]); }); };
    setTimeout(askTidy, 4000);
    const go = () => { if (meterTapped()) setMeterOpen(true); };
    go();
    const sub = AppState.addEventListener("change", (st) => { if (st === "active") { setTimeout(go, 150); void drainNativeLog(); askTidy(); } });
    const timer = setInterval(() => { if (AppState.currentState === "active" && calm()) void drainNativeLog(); }, 60_000);
    return () => { sub.remove(); clearInterval(timer); };
  }, []);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [chatsOpen, setChatsOpen] = useState(false);
  const [pickOpen, setPickOpen] = useState(false);
  const [pickMode, setPickMode] = useState<"attach" | "doc">("attach");
  const [docChat, setDocChat] = useState<{ name: string; pages: DocPage[]; label: "Page" | "Part" } | null>(null);
  const docChatRef = useRef(docChat);
  docChatRef.current = docChat;
  const [docLoading, setDocLoading] = useState(false);
  const [askMode, setAskMode] = useState<AskMode>("auto");
  const askModeRef = useRef<AskMode>("auto");
  askModeRef.current = askMode;
  const [modeSheetOpen, setModeSheetOpen] = useState(false);
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    void loadPins().then((p) => setPinnedIds(new Set(p.map((x) => x.id))));
  }, [chatsOpen]);
  const [cardView, setCardView] = useState<{ kind: "doc" | "media"; path: string; name: string; items?: ViewItem[] } | null>(null);
  const [actionMsg, setActionMsg] = useState<StoredMessage | null>(null);
  const [infoPage, setInfoPage] = useState<null | "whatsnew" | "guide">(null);
  const [newReleases, setNewReleases] = useState<Release[]>([]);
  const [notesOpen, setNotesOpen] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const [devNotesOpen, setDevNotesOpen] = useState(false);
  const [videosOpen, setVideosOpen] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkPending, setLinkPending] = useState<SharePayload | null>(null);
  const [linkFull, setLinkFull] = useState(false);
  // Files sent from the Files page are the user's own files: never delete them afterwards (shared-in copies are cleaned up).
  const linkKeep = useRef(false);
  const [linkStart, setLinkStart] = useState<"phone" | "ring" | "clipboard" | "add" | "voice" | undefined>(undefined);
  const chat = useChatState();
  const [usedFeatures, setUsedFeatures] = useState<string[]>([]);
  useEffect(() => { void loadUsed().then(setUsedFeatures); }, []);
  // Shared clipboard: while Diablo is open, text copied here goes to the other devices (only if switched on in Devices).
  useEffect(() => {
    let stop: (() => void) | null = null;
    void import("@/lib/shared-devices").then((m) => { stop = m.startClipShare(); }).catch(() => undefined);
    return () => { stop?.(); };
  }, []);
  // Habits: around the time you usually ask for something, Diablo offers it (once a day).
  useEffect(() => {
    const sr = setTimeout(() => { void runSelfReview().then((r) => { if (r && r.found.length) void reportFindings(r.found); }); }, 20000);
    const t = setTimeout(() => { void maybeWeeklyHard(); void habitOffer().then(async (m) => { const r = m ?? (await routineOffer()) ?? (await anticipate()) ?? (await jobOffer()) ?? (await skillIdea()); if (r) addMessage("assistant", r, "text"); }); }, 8000);
    const again = AppState.addEventListener("change", (st) => { if (st === "active") void anticipate().then((r) => { if (r) addMessage("assistant", r, "text"); }); });
    return () => { clearTimeout(t); clearTimeout(sr); again.remove(); };
  }, []);
  // Diablo tells you in the chat when it has written a note for you (reports, weekly ideas).
  useEffect(() => {
    onAnnounce((t) => setMessages((cur) => [...cur, makeMessage("assistant", t, "text")]));
    return () => onAnnounce(null);
  }, []);
  // Diablo's brain: studies and shares what it learned with paired devices every few hours while the app is open.
  useEffect(() => {
    let stop: (() => void) | null = null;
    void import("@/lib/brain-study").then((m) => { stop = m.startBrain(); }).catch(() => undefined);
    return () => { stop?.(); };
  }, []);
  const openPhone = (start: "phone" | "ring" | "clipboard" | "add" | "voice" = "phone") => {
    void markUsed(start === "ring" ? "ring" : "phone");
    linkKeep.current = false;
    setLinkPending(null);
    setLinkStart(start);
    setLinkOpen(true);
  };
  // The Quick Settings tile "Send to my phone" opens Diablo and leaves a note here.
  useEffect(() => {
    if (!hasLink()) return;
    const check = () => { retryQueued(""); if (takeTileRequest()) openPhone("phone"); };
    check();
    const sub = AppState.addEventListener("change", (st) => { if (st === "active") check(); });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Stay connected to the paired phones and PC: restart listening when the app opens, take in what the PC sent, keep the PC's notes view fresh.
  useEffect(() => {
    if (!hasLink()) return;
    const tick = () => {
      ensureLink();
      void pullLinkInbox().then(() => syncPcSnapshot());
    };
    tick();
    // A newer Diablo sent by a paired phone: say so and offer to install it.
    onUpdateOffer((u) => {
      if (compareVersions(u.ver, Constants.expoConfig?.version ?? "0.0.0") <= 0) return;
      appAlert("Newer Diablo received", `${u.from} sent Diablo ${u.ver}. You have ${Constants.expoConfig?.version ?? "an older version"}. Install it now? Your notes and settings stay.`, [
        { text: "Later", style: "cancel" },
        { text: "Install", onPress: () => { const r = openItem(u.path, false); if (!r.ok) appAlert("Could not open it", r.error ?? "Open the file from your Diablo Link folder instead."); } },
      ]);
    });
    onReconnect((e) => askReconnect(e));
    onKeyRequest((m) => confirmWithUser(m));
    onPcCommand((cmd, text) => {
      if (cmd === "say" && text.trim()) Speech.speak(text.slice(0, 500));
      else if (cmd === "openapp" && text.trim()) void findApp(text.trim().slice(0, 60)).then((a) => { if (a) launchApp(a.pkg); });
    });
    const off = onNotesChanged(() => void syncPcSnapshot());
    const sub = AppState.addEventListener("change", (st) => { if (st === "active") tick(); });
    const timer = setInterval(() => { if (AppState.currentState === "active" && calm()) void pullLinkInbox(); }, 5000);
    return () => { off(); onUpdateOffer(null); onReconnect(null); onKeyRequest(null); onPcCommand(null); sub.remove(); clearInterval(timer); };
  }, []);
  // Back always goes one step: a screen opened from another screen brings that screen back when it closes.
  const returnTo = useRef<(() => void) | null>(null);
  const goTo = (hideParent: () => void, showChild: () => void, restoreParent: () => void) => {
    returnTo.current = restoreParent;
    hideParent();
    showChild();
  };
  const finishChild = (hideChild: () => void) => {
    hideChild();
    const back = returnTo.current;
    returnTo.current = null;
    back?.();
  };
  const [displayOpen, setDisplayOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [pdfMakerOpen, setPdfMakerOpen] = useState(false);
  const [pdfMakerInitial, setPdfMakerInitial] = useState<{ uri: string; name: string }[] | undefined>(undefined);
  const [sharePayload, setSharePayload] = useState<SharePayload | null>(null);
  const [shareMore, setShareMore] = useState(false);
  const [openedView, setOpenedView] = useState<ViewItem[] | null>(null); // a picture or video opened with Diablo from another app
  const [openedDoc, setOpenedDoc] = useState<{ path: string; name: string } | null>(null); // a PDF or Office file opened with Diablo
  const [openedLine, setOpenedLine] = useState<string | null>(null);
  // Something shared to Diablo from another app: at start, when the app comes back, or while it is open.
  useEffect(() => {
    const check = () => void takeShare().then((p) => {
      if (!p) return;
      const f = p.view && p.files.length === 1 ? p.files[0] : null;
      const route = f ? routeOpened(f) : "share";
      if (f && route === "viewer") return setOpenedView([{ path: f.path, name: f.name }]);
      if (f && route === "music") return playQueue([{ path: f.path, name: f.name }], 0);
      if (f && route === "doc" && f.path.startsWith("file://")) return setOpenedDoc({ path: f.path.slice(7), name: f.name });
      if (f && route === "notes") {
        return appAlert(f.name, "Import this into your notes? Nothing is deleted, and notes already there are skipped.", [
          { text: "Import", onPress: () => void runNoteImport([{ uri: f.path, name: f.name, size: f.size }], (t) => setOpenedLine(t)) },
          { text: "Cancel", style: "cancel" },
        ]);
      }
      setShareMore(false);
      setSharePayload(p);
    });
    check();
    const sub = AppState.addEventListener("change", (st) => { if (st === "active") check(); });
    const off = onShareReceived(check);
    return () => { sub.remove(); off?.(); };
  }, []);
  // What Diablo noticed in the background: dates and money become questions in Tasks & inbox.
  useEffect(() => {
    const take = () => {
      void ingestScoutFindings(kv).catch(() => undefined);
      void syncScoutTasks(kv);
      if (scoutStatus()?.digest) void syncDigestKey(settingsRef.current).catch(() => undefined);
    };
    take();
    const sub = AppState.addEventListener("change", (st) => { if (st === "active") take(); });
    return () => sub.remove();
  }, []);
  const closeShare = (keepFiles = false) => {
    if (sharePayload && !keepFiles) void cleanSharedFiles(sharePayload.files);
    setSharePayload(null);
    setShareMore(false);
  };
  const chooseShare = async (action: ShareAction) => {
    const p = sharePayload;
    if (!p) return;
    const say = (t: string) => setMessages((cur) => [...cur, makeMessage("assistant", t, "text")]);
    try {
      if (action === "note") {
        const n = noteFromShare(p);
        const saved = await addNote(kv, n.text, n.title);
        let kept = 0;
        for (const f of p.files.slice(0, 10)) {
          try {
            await attachFile(kv, saved.id, { uri: f.path, name: f.name, mime: f.mime, kind: attKindOf(f.mime, f.name) });
            kept++;
          } catch {
            /* too big or the note is full; the rest still go in */
          }
        }
        say(`Saved as a note: “${n.title}”.${kept ? ` ${kept} file${kept === 1 ? "" : "s"} kept inside it.` : ""}`);
      } else if (action === "task") {
        const title = taskTitleFromShare(p);
        await addTask(kv, title, undefined, { source: "shared" });
        void import("@/lib/reminders").then((m) => m.rescheduleReminders(kv));
        say(`Added a task: “${title}”. I'll remind you every day until you tell me it's done.`);
      } else if (action === "phone") {
        linkKeep.current = false;
        setLinkPending(p);
        setLinkOpen(true);
        setSharePayload(null);
        return;
      } else if (action === "video") {
        const lib = await import("@/lib/saved-videos");
        const r = await lib.addFromLink(linkIn(p.text) ?? p.text);
        if (!r.ok) say(r.error);
        else {
          say(`${r.fresh ? "Saved" : "Already saved"}: “${r.video.title}”. Getting the captions now. You'll find it under Saved videos in the menu.`);
          void lib.fetchCaptions(r.video.id).then((t) => say(t.ok ? `Captions saved for “${r.video.title}”. Open Saved videos to ask about it.` : `${t.error} Open Saved videos and tap “Get text” if you want Gemini to write it.`));
        }
      } else if (action === "ask") {
        setDraft(p.text.trim());
      } else if (action === "read") {
        const reader = await import("@/lib/reader");
        const link = linkIn(p.text);
        const pdf = p.files.find(isPdf);
        const r = pdf ? await reader.readPdf(pdf.path) : link ? await reader.readUrl(link) : reader.readText(p.text, p.subject || "Shared text");
        say(r.ok ? `Reading aloud: “${r.title}”. Say “pause” or “stop reading” any time.` : r.error);
        if (pdf && r.ok) void cleanSharedFiles(p.files);
      } else if (action === "pdf-maker") {
        setPdfMakerInitial(p.files.filter(isImage).map((f) => ({ uri: f.path, name: f.name })));
        setPdfMakerOpen(true);
        closeShare(true);
        return;
      } else if (action === "attach") {
        const added: Attachment[] = [];
        for (const f of p.files.filter((x) => isImage(x) || isPdf(x)).slice(0, 4)) {
          const a = await attachmentFromShared(f);
          if (a) added.push(a);
        }
        if (!added.length) say("Those files are too large to show to Diablo. Try a smaller one.");
        else setAttachments((cur) => [...cur, ...added].slice(0, 4));
      }
    } catch (error) {
      appAlert("Couldn't do that", error instanceof Error ? error.message : "That did not work.");
    }
    closeShare();
  };
  useEffect(() => {
    setPdfMakerOpener(() => setPdfMakerOpen(true));
    return () => setPdfMakerOpener(null);
  }, []);
  const [ringing, setRinging] = useState<AlarmItem | null>(null);
  const ringingRef = useRef<AlarmItem | null>(null);
  ringingRef.current = ringing;
  const [configured, setConfigured] = useState<ProviderId[]>([]);

  const messagesRef = useRef<StoredMessage[]>([]);
  messagesRef.current = messages;
  const settingsRef = useRef(settings);
  const greetingText = useMemo(() => greeting(settings.personaStyle, settings.personaAddress) ?? "How can I help?", [settings.personaStyle, settings.personaAddress]);
  settingsRef.current = settings;
  const lastSaved = useRef("[]");
  const lastRecordingUri = useRef<string | null>(null);
  const recordingStartedAt = useRef(0);
  const stoppingRef = useRef(false);
  const nativeSession = useRef<NativeSession | null>(null);
  const [livePartial, setLivePartial] = useState("");
  const [inputHeight, setInputHeight] = useState(40);
  const [kbOpen, setKbOpen] = useState(false);
  useEffect(() => {
    const a = Keyboard.addListener("keyboardDidShow", () => setKbOpen(true));
    const b = Keyboard.addListener("keyboardDidHide", () => setKbOpen(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  const liveScroll = useRef<ScrollView>(null);
  const playerRef = useRef<ReturnType<typeof createAudioPlayer> | null>(null);

  const started = settings.onboarded;

  // --- Load persisted conversation and settings on launch -------------------
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [loadedSettings, loaded] = await Promise.all([loadSettings(kv), loadMessages(kv)]);
      if (cancelled) return;
      setSettings(loadedSettings);
      void startResearchPersistence(kv);
      void startReportPersistence(kv);
      stopNotesSync.current?.();
      stopNotesSync.current = startNotesAutoSync();
      // After an update, show what changed once. A brand-new install sees nothing until its first update.
      try {
        const current = Constants.expoConfig?.version ?? "";
        const seen = await kv.getItem("diablo.lastSeenVersion");
        if (current && seen !== current) {
          await kv.setItem("diablo.lastSeenVersion", current);
          if (loadedSettings.onboarded) {
            const fresh = releasesSince(seen, current);
            if (fresh.length) {
              setNewReleases(fresh);
              setInfoPage("whatsnew");
            }
          }
        }
      } catch {
        // Never block the app over release notes.
      }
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
      void archiveCount(kv).then((n) => setNextOlder(n - 1)).catch(() => undefined);
      setHydrated(true);
      reportReady();
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void configuredProviders().then(setConfigured);
  }, []);

  // The daily summary: ready from 12 noon, shown in the chat the first time the app is open after that.
  const [readAsk, setReadAsk] = useState(false);
  const askRef = useRef<{ text: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const endAsk = () => { if (askRef.current) { clearTimeout(askRef.current.timer); askRef.current = null; } setReadAsk(false); };
  const readOut = (text: string) => {
    const chunks = chunkForSpeechFast(text);
    if (!chunks.length) return;
    voiceNow.current = voiceSettings(settingsRef.current.personaStyle, settingsRef.current.deeperVoice);
    pauseReaderForReply();
    getSpeechQueue().play(chunks);
  };
  const beginAsk = (text: string) => {
    endAsk();
    const timer = setTimeout(endAsk, ASK_SECONDS * 1000);
    askRef.current = { text, timer };
    setReadAsk(true);
    if (conversationRef.current) readOut(ASK_LINE);
  };
  useEffect(() => {
    if (!hydrated || !started) return;
    let busy = false;
    const check = async () => {
      if (busy || AppState.currentState !== "active") return;
      busy = true;
      try {
        const issuesLine = await dueIssues().catch(() => null);
        if (issuesLine) setMessages((cur) => [...cur, makeMessage("assistant", issuesLine, "text")]);
        const text = await dueSummary();
        if (!text) return;
        setMessages((cur) => [...cur, makeMessage("assistant", text, "text")]);
        const mode = await dailyMode();
        if (mode === "always") readOut(text);
        else if (mode === "ask") beginAsk(text);
      } catch { /* try again later */ } finally { busy = false; }
    };
    const first = setTimeout(() => void check(), 3000);
    const sub = AppState.addEventListener("change", (st) => { if (st === "active") void check(); });
    const timer = setInterval(() => void check(), 5 * 60_000);
    return () => { clearTimeout(first); sub.remove(); clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, started]);
  // The screen name that goes on failure lines and slow-tap lines in the activity log.
  useEffect(() => {
    const open: [boolean, string][] = [[filesOpen, "Files"], [notesOpen, "Notes"], [linkOpen, "Phones"], [devNotesOpen, "Phone notes"], [inboxOpen, "Inbox"], [videosOpen, "Saved videos"], [peopleOpen, "People"], [meterOpen, "Data use"], [activityOpen, "Activity"], [devicesOpen, "Devices"], [securityOpen, "Security"], [builderOpen, "Builder"], [googleOpen, "Google"], [skillsOpen, "Skills"], [alarmsOpen, "Alarms"], [scoutOpen, "Scout"], [chatsOpen, "Chats"], [dataPanelOpen, "Data"], [providersOpen, "Providers"], [voicePanelOpen, "Voice settings"], [displayOpen, "Display"], [pdfMakerOpen, "PDF maker"], [searchOpen, "Search"]];
    setScreen(open.find(([on]) => on)?.[1] ?? "Chat");
  }, [filesOpen, notesOpen, linkOpen, devNotesOpen, inboxOpen, videosOpen, peopleOpen, meterOpen, activityOpen, devicesOpen, securityOpen, builderOpen, googleOpen, skillsOpen, alarmsOpen, scoutOpen, chatsOpen, dataPanelOpen, providersOpen, voicePanelOpen, displayOpen, pdfMakerOpen, searchOpen]);
  // --- Persist the conversation (debounced, and immediately when backgrounded)
  const persist = useCallback(async () => {
    const snapshot = messagesRef.current;
    const serialized = JSON.stringify(snapshot);
    if (serialized === lastSaved.current) return;
    try {
      const live = await saveMessages(kv, snapshot, serialized);
      if (live.length === snapshot.length) {
        lastSaved.current = serialized;
      } else {
        const liveIds = new Set(live.map((m) => m.id));
        const moved = snapshot.filter((m) => !liveIds.has(m.id));
        const archived = new Set(moved.map((m) => m.id));
        lastSaved.current = JSON.stringify(live);
        // They leave the live list but stay on screen, so nothing seems to vanish while you read.
        if (archived.size) { setOlder((o) => [...o, ...moved]); setMessages((cur) => cur.filter((m) => !archived.has(m.id))); }
      }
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
    setOlder([]);
    void archiveCount(kv).then((n) => setNextOlder(n - 1)).catch(() => undefined);
  }, []);
  const loadOlder = useCallback(async () => {
    const n = nextOlder;
    if (n < 0) return;
    setNextOlder(n - 1);
    const chunk = await loadArchiveChunk(kv, n).catch(() => null);
    if (chunk) setOlder((o) => [...chunk, ...o]);
    else void logActivity({ tool: "chat", cat: "other", summary: "An older batch of chat messages could not be read (it is still stored)", ok: false });
  }, [nextOlder]);
  const shown = useMemo(() => (older.length ? [...older, ...messages] : messages), [older, messages]);

  const updateSettings = (next: DiabloSettings) => {
    setSettings(next);
    void saveSettings(kv, next);
  };

  // --- Derived UI state -------------------------------------------------------
  const isBusy = voiceState === "processing" || agentBusy || transcribeMutation.isPending;
  const isListening = voiceState === "listening";
  const canSend = (Boolean(draft.trim()) || attachments.length > 0) && !isBusy;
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
  // A reading that was paused so a reply could be spoken; it carries on afterwards.
  const readerPausedForReply = useRef(false);
  const voiceNow = useRef({ rate: 1, pitch: 1 });
  const speechQueue = useRef<SpeechQueue | null>(null);
  const getSpeechQueue = () => {
    if (speechQueue.current) return speechQueue.current;
    const engine: SpeechEngine = {
      speak: (text, plain, h) =>
        Speech.speak(text, {
          language: "en-US",
          ...(plain ? {} : { rate: voiceNow.current.rate, pitch: voiceNow.current.pitch }),
          onStart: h.onStart,
          onDone: h.onDone,
          onStopped: h.onStopped,
          onError: h.onError,
        }),
      stop: () => Speech.stop(),
      wake: () => void Speech.getAvailableVoicesAsync().catch(() => undefined),
    };
    speechQueue.current = new SpeechQueue(
      engine,
      { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) },
      () => Date.now(),
      {
        onSpeaking: () => setVoiceState("speaking"),
        onFinished: (failed) => {
          setVoiceState((st) => (st === "speaking" ? "idle" : st));
          if (failed) addMessage("assistant", "I couldn't speak that aloud just now, but the text is above.", "text");
          resumeReaderAfterReply();
        },
        log: (e) => logVoice({ stage: "speak", ok: e.ok, reason: e.reason, ms: e.ms }),
      },
    );
    return speechQueue.current;
  };
  const pauseReaderForReply = () => {
    void import("@/lib/reader").then((r) => {
      if (r.readerStatus().state === "playing") {
        r.controlReader("pause");
        readerPausedForReply.current = true;
      }
    }).catch(() => undefined);
  };
  const resumeReaderAfterReply = () => {
    if (!readerPausedForReply.current) return;
    readerPausedForReply.current = false;
    void import("@/lib/reader").then((r) => r.controlReader("resume")).catch(() => undefined);
  };

  const stopSpeaking = useCallback(() => {
    speechQueue.current?.stop();
    setVoiceState((st) => (st === "speaking" ? "idle" : st));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const speak = useCallback((text: string) => {
    const chunks = chunkForSpeechFast(text);
    if (!chunks.length || (!settingsRef.current.speakReplies && !conversationRef.current)) {
      setVoiceState("idle");
      return;
    }
    voiceNow.current = voiceSettings(settingsRef.current.personaStyle, settingsRef.current.deeperVoice);
    pauseReaderForReply();
    getSpeechQueue().play(chunks);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Coming back to the app: a voice that froze in the background must not stay "speaking".
  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active" && speechQueue.current?.speaking === false) setVoiceState((v) => (v === "speaking" ? "idle" : v));
    });
    return () => sub.remove();
  }, []);

  // Wake the phone's speech engine at start so the first reply is not delayed by it starting up.
  useEffect(() => {
    void Speech.getAvailableVoicesAsync().catch(() => undefined);
  }, []);

  const lastAssistantReply = () =>
    [...messagesRef.current]
      .reverse()
      .find((m) => m.role === "assistant" && m.kind === "text")?.text;

  const repeatLastReply = () => {
    const text = lastAssistantReply();
    if (text) speak(text);
  };

  const startDocChat = async (path: string, name: string) => {
    if (!docKind(name)) return appAlert("Not a document", "Pick a PDF, Word, Excel or PowerPoint file.");
    setDocLoading(true);
    try {
      const r = await documentPages(path, name);
      if (!r.ok || !r.pages?.length || !r.label) return appAlert("Couldn't open that document", r.error ?? "It has no text I can read.");
      setDocChat({ name, pages: r.pages, label: r.label });
      addMessage("assistant", `I have opened “${name}” (${r.pages.length} ${r.label.toLowerCase()}${r.pages.length === 1 ? "" : "s"}). Ask me anything about it and I will tell you where I found the answer.`, "text");
    } catch {
      appAlert("Couldn't open that document", "Something went wrong while reading it.");
    } finally {
      setDocLoading(false);
    }
  };

  const deleteCardFile = (path: string) =>
    appAlert("Delete?", `“${path.split("/").pop()}” will go to the recycle folder, where it stays for 30 days.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => { if (trashItem(path).ok) setCardView(null); } },
    ]);

  const runMessageAction = async (action: MessageAction) => {
    const msg = actionMsg;
    setActionMsg(null);
    if (!msg) return;
    const text = plainText(msg.text);
    if (!text) return;
    const done = (t: string) => addMessage("assistant", t, "text");
    try {
      if (action === "pin") {
        const next = await togglePinned(msg);
        setPinnedIds(new Set(next.map((x) => x.id)));
        done(next.some((x) => x.id === msg.id) ? "Pinned. Find it under Chats, Pinned." : "Unpinned.");
      } else if (action === "copy") {
        await copyText(text);
      } else if (action === "read") {
        const chunks = chunkForSpeechFast(text);
        if (!chunks.length) return;
        voiceNow.current = voiceSettings(settingsRef.current.personaStyle, settingsRef.current.deeperVoice);
        pauseReaderForReply();
        getSpeechQueue().play(chunks);
      } else if (action === "phone") {
        void markUsed("phone");
        linkKeep.current = false;
        setLinkStart(undefined);
        setLinkPending({ text, subject: "", files: [] });
        setLinkOpen(true);
      } else if (action === "share") {
        await Share.share({ message: text });
      } else if (action === "note") {
        await addNote(kv, text, titleFrom(text));
        done("Saved as a note.");
      } else if (action === "task") {
        await addTask(kv, titleFrom(text));
        done("Added to your tasks.");
      } else {
        const minutes = action === "remind-hour" ? 60 : minutesToMorning(new Date());
        const r = await createAlarm(kv, alarmScheduler, { minutesFromNow: minutes, label: titleFrom(text) });
        done(r.ok ? (action === "remind-hour" ? "I will remind you in an hour." : "I will remind you tomorrow morning at 9.") : `I couldn't set that reminder: ${r.error}`);
      }
    } catch {
      done("That did not work.");
    }
  };

  useEffect(
    () => () => {
      speechQueue.current?.stop();
      Speech.stop();
      try {
        playerRef.current?.remove();
      } catch {
        // already released
      }
    },
    [],
  );

  const announceSwitch = useCallback(
    (info: { from: ProviderId; to: ProviderId; reason: string }) => {
      // Shown only as the live status line (it is replaced by the next step); the Activity log keeps the record.
      setProgress(`${info.reason}, trying ${PROVIDERS[info.to].name}…`);
      void logActivity({ tool: "switch", summary: `${info.reason}, so I switched to ${PROVIDERS[info.to].name}.`, cat: "ai", ok: true });
    },
    [],
  );

  const sttLabel = (() => {
    const names = configured.filter((p) => PROVIDERS[p].stt).map((p) => PROVIDERS[p].name);
    return names.length
      ? `Ready · direct from this phone (${names.join(", ")})`
      : "Not available: add a Groq, Mistral or OpenRouter key";
  })();

  // --- The agent turn -------------------------------------------------------------
  /** Adds the personality to a reply the phone wrote itself. Facts, errors and warnings stay plain and first. */
  const dressLocal = (text: string) => dress(text, settingsRef.current.personaStyle, settingsRef.current.personaAddress);

  const stopNotesSync = useRef<(() => void) | null>(null);
  const turnId = useRef(0);
  const stopNow = useRef<(() => void) | null>(null);
  const touchTurn = useRef<(() => void) | null>(null);
  const runTurnInner = async (text: string, kind: "text" | "voice") => {
    // First of all, before anything is remembered or shown: the private creator exchange (its secret never enters chat, habits or any AI).
    if (attachmentsRef.current.length === 0) {
      const rit = await ritual.handle(text, kind);
      setSecretTyping(ritual.wantsSecret());
      if (rit) {
        setDraft("");
        if (rit.show) addMessage("user", rit.show, kind);
        setMessages((cur) => [...cur, makeMessage("assistant", rit.reply, "text")]);
        speak(rit.reply);
        setVoiceState("idle");
        return;
      }
    }
    if (attachmentsRef.current.length === 0) {
      const idea = await answerSkillIdea(text);
      if (idea) {
        setDraft("");
        addMessage("user", text, kind);
        addMessage("assistant", idea, "text");
        speak(idea);
        setVoiceState("idle");
        return;
      }
    }
    text = confirmHabit(text);
    if (attachmentsRef.current.length === 0 && parseCheckThat(text)) {
      const again = takeCheckable();
      if (again) { addMessage("user", text, kind); setDraft(""); await runTurnInner(again, kind); return; }
    }
    if (attachmentsRef.current.length === 0) text = followUp(text);
    if (attachmentsRef.current.length === 0) { void noteSaid(text); void learnPersonal(text); }
    const myTurn = turnId.current;
    const mode = askModeRef.current;
    if (mode === "private" && attachmentsRef.current.length > 0) {
      appAlert("Private question", "A private question is sent without attachments. Remove them or choose another mode.");
      return;
    }
    if (mode !== "auto") {
      askModeRef.current = "auto";
      setAskMode("auto");
    }
    stopSpeaking();
    const atts = attachmentsRef.current;
    setAttachments([]);
    const shown = text || (atts.length ? "Please look at the attached file and tell me what matters." : text);
    // A saved question that is being tried again is answered under the message already in the chat, not under a second copy of it.
    const priorMessage = retryMeta.current && atts.length === 0 ? earlierUserMessage(messagesRef.current, shown) : undefined;
    const userMessage = priorMessage ?? addMessage("user", atts.length ? `${shown}\n${attachmentNote(atts)}` : shown, kind);
    setDraft("");
    if (atts.length === 0) {
      // Corrections: "no, make it 3:41", "cancel that", "undo" change the alarm or reminder just made.
      {
        const lastA = await loadLast(kv);
        const cor = lastA ? parseCorrection(text, lastA.snap?.hour ?? lastA.before?.hour) : null;
        const fixed = cor ? await applyCorrection(cor, kv, alarmScheduler) : null;
        if (fixed) {
          setMessages((cur) => [...cur, makeMessage("assistant", fixed, "text")]);
          speak(fixed);
          setVoiceState("idle");
          return;
        }
        setSaid(text);
      }
      // Screenshot self-review: "show my bug report", "review my screenshots now", "clear my bug report".
      const rc = reviewCommand(text);
      if (rc) {
        let reply: string;
        if (rc === "report") reply = await bugReport();
        else if (rc === "clear") { await clearFindings(); reply = "Cleared."; }
        else {
          const r = await runSelfReview(true);
          if (r && r.found.length) void reportFindings(r.found);
          reply = !r ? "I could not look just now. I need all-files access, screenshots switched on in Inbox settings, and an AI key." : r.found.length ? `I looked at ${r.looked} new screenshot${r.looked === 1 ? "" : "s"} of me and found ${r.found.length} thing${r.found.length === 1 ? "" : "s"}. Say "show my bug report" to read it here.` : `I looked at ${r.looked} new screenshot${r.looked === 1 ? "" : "s"} of me and found nothing wrong.`;
        }
        setMessages((cur) => [...cur, makeMessage("assistant", reply, "text")]);
        if (rc !== "report") speak(reply);
        setVoiceState("idle");
        return;
      }
      // The answer to "Do you want me to read it aloud?" (any other message just ends the question).
      if (askRef.current) {
        const pendingText = askRef.current.text;
        const ans = parseReadAnswer(text);
        endAsk();
        if (ans) {
          if (ans === "always" || ans === "never") await setDailyMode(ans);
          if (ans === "yes" || ans === "always") readOut(pendingText);
          const said = ans === "always" || ans === "never" ? modeConfirmation(ans) : ans === "no" ? "Okay." : null;
          if (said) setMessages((cur) => [...cur, makeMessage("assistant", said, "text")]);
          setVoiceState("idle");
          return;
        }
      }
      // "Daily summary", "summary of yesterday", "read yesterday's summary", "always read my daily summary".
      const issuesCmd = parseIssuesCommand(text);
      if (issuesCmd) {
        const r = await issuesFor(issuesCmd.daysAgo, true);
        setMessages((cur) => [...cur, makeMessage("assistant", `${r.text}

I saved this as a note too, so you can copy it.`, "text")]);
        setVoiceState("idle");
        return;
      }
      const daily = parseDailyCommand(text);
      if (daily) {
        if (daily.kind === "mode") {
          await setDailyMode(daily.mode);
          setMessages((cur) => [...cur, makeMessage("assistant", modeConfirmation(daily.mode), "text")]);
        } else {
          const said = await summaryFor(daily.daysAgo);
          setMessages((cur) => [...cur, makeMessage("assistant", said, "text")]);
          if (daily.read) readOut(said);
        }
        setVoiceState("idle");
        return;
      }
      // "Clear my activity except the last 7 days": asked and confirmed here, never done silently.
      const clearMode = parseClearCommand(text);
      if (clearMode) {
        const said = (await confirmWithUser(`Clear ${clearWords(clearMode)} from the activity log?`)) ? await clearLog(clearMode) : "Okay, I left your activity log as it is.";
        setMessages((cur) => [...cur, makeMessage("assistant", said, "text")]);
        setVoiceState("idle");
        return;
      }
      // Skills Diablo learned or made: "what skills did you make", "allow …", "teach yourself to …", or a skill's own phrase.
      const sk = await skillCommand(text);
      if (sk) {
        setMessages((cur) => [...cur, makeMessage("assistant", sk.reply, "text")]);
        speak(sk.reply);
        let good = true;
        for (const step of sk.run ?? []) { try { await runTurnInner(step, kind); } catch { good = false; break; } }
        if (sk.skill) void noteSkillRun(sk.skill, good);
        if (sk.skill && good) markTurn(`skill:${sk.skill}`);
        setVoiceState("idle");
        return;
      }
      // Questions about its own activity and phone-wide searches are answered on the phone itself.
      const own =
        (isSelfTestCommand(text) ? await selfTestReply() : null) ??
        (isScoreCommand(text) ? await scoreAnswer() : null) ??
        (isCutOffComplaint(text) ? cutOffReply() : null) ??
        (await tidyReply(text)) ??
        (await lessonsReply(text)) ??
        (isAloneQuestion(text) ? await aloneReply() : null) ??
        (parseEverything(text) ? await everythingAbout(parseEverything(text)!) : null) ??
        (isStorageQuestion(text) ? await storageHealth() : null) ??
        (await thinkSettingAnswer(text)) ??
        (isHardTestCommand(text) ? await startHardTest() : null) ??
        (isHardScoreCommand(text) ? await hardAnswer() : null) ??
        (await recipeReply(text, { kv, confirm: confirmWithUser, originMessageId: userMessage.id }, allowedToolsFor(settingsRef.current.enabledSkills))) ??
        (await p2pCommand(text)) ??
        (await dataReply(text)) ??
        (await scorecardReply(text)) ??
        (await webReply(text)) ??
        (await activityReply(text)) ??
        (await searchReply(text));
      if (own) {
        setMessages((cur) => [...cur, makeMessage("assistant", own, "text")]);
        setVoiceState("idle");
        return;
      }
      // Routines: "yes" to an offer, or "run my morning routine" runs the saved steps one after another.
      const rt = await routineCommand(text);
      if (rt) {
        setMessages((cur) => [...cur, makeMessage("assistant", rt.reply, "text")]);
        speak(rt.reply);
        for (const step of rt.run ?? []) await runTurnInner(step, kind);
        setVoiceState("idle");
        return;
      }
    }
    if (atts.length === 0) {
      const wanted = parseStyleCommand(text);
      if (wanted) {
        updateSettings({ ...settingsRef.current, personaStyle: wanted });
        const said = styleConfirmation(wanted, settingsRef.current.personaAddress);
        setMessages((cur) => [...cur, makeMessage("assistant", said, "text")]);
        speak(said);
        setVoiceState("idle");
        return;
      }
    }
    const phoneCmd = atts.length === 0 && hasLink() ? phoneCommand(text) : null;
    if (phoneCmd) {
      const last = [...messages].reverse().find((m) => m.role === "assistant" && m.kind === "text")?.text ?? "";
      if (phoneCmd === "ring") {
        setMessages((cur) => [...cur, makeMessage("assistant", "Ringing your other phone.", "text")]);
        openPhone("ring");
      } else if (phoneCmd === "send-last" && plainText(last)) {
        setMessages((cur) => [...cur, makeMessage("assistant", "Choose where to send it.", "text")]);
        void markUsed("phone");
        linkKeep.current = false;
        setLinkStart(undefined);
        setLinkPending({ text: plainText(last), subject: "", files: [] });
        setLinkOpen(true);
      } else {
        setMessages((cur) => [...cur, makeMessage("assistant", "Opening your other phone.", "text")]);
        openPhone("phone");
      }
      setVoiceState("idle");
      return;
    }
    if (atts.length === 0 && wantsFilesScreen(text)) {
      const said = "Opening your files.";
      setMessages((cur) => [...cur, makeMessage("assistant", said, "text")]);
      setFilesOpen(true);
      setVoiceState("idle");
      return;
    }
    if (atts.length === 0 && wantsPdfMaker(text)) {
      const said = "Opening the pictures-to-PDF screen. Tick your pictures, put them in order, then tap Make PDF.";
      setMessages((cur) => [...cur, makeMessage("assistant", said, "text")]);
      setPdfMakerOpen(true);
      setVoiceState("idle");
      return;
    }
    if (atts.length === 0 && allowedToolsFor(settingsRef.current.enabledSkills).includes("reader_control")) {
      // Reading controls are instant and never go through an AI.
      const reader = await import("@/lib/reader");
      const cmd = parseReaderCommand(text, reader.readerStatus().state !== "idle");
      if (cmd) {
        const said = reader.controlReader(cmd);
        setMessages((cur) => [...cur, makeMessage("assistant", said, "text")]);
        if (cmd === "pause" || cmd === "stop") speak(said);
        setVoiceState("idle");
        return;
      }
    }
    setAgentBusy(true);
    setVoiceState("processing");
    setProgress(waitingLine(settingsRef.current.personaStyle, settingsRef.current.personaAddress));
    // Plain alarm, timer and clock commands run right here: instant, free, and they work without internet.
    if (atts.length === 0) {
      let heard: Understood | null = null;
      {
        // The strict patterns first; then Diablo's own understanding of the same requests said in other words (no AI, no internet).
        await noteCorrection(text);
        void noteFeedback(text).then((n) => { if (n) addMessage("assistant", n, "text"); });
        const strictPhone = parsePhone(text);
        heard = strictPhone ? null : parseOffline(text).kind === "none" ? await understandLocal(text) : null;
        const phone = strictPhone ?? (heard && !isClockKind(heard.cmd.kind) ? (heard.cmd as PhoneCommand) : null);
        if (phone && allowedToolsFor(settingsRef.current.enabledSkills).includes(phone.kind)) {
          try {
            const reply = await runPhone(phone, { kv, confirm: confirmWithUser, originMessageId: userMessage.id }, allowedToolsFor(settingsRef.current.enabledSkills));
            if (reply) {
              markTurn(`intent:${heard?.id ?? phone.kind}`);
              const said = dressLocal(reply);
            setMessages((cur) => [...cur, makeMessage("assistant", said, "text")]);
              speak(said);
              setAgentBusy(false);
              setProgress(null);
              return;
            }
          } catch {
            /* fall through to the AI */
          }
        }
      }
      const parsed = parseOffline(text);
      const local = parsed.kind === "none" && heard && isClockKind(heard.cmd.kind) ? (heard.cmd as OfflineCommand) : parsed;
      if (LOCAL_FIRST.includes(local.kind)) {
        try {
          const reply = await runOffline(local, { kv, confirm: confirmWithUser, originMessageId: userMessage.id });
          if (reply) {
            markTurn(`intent:${heard?.id ?? local.kind}`);
            const said = dressLocal(reply);
            setMessages((cur) => [...cur, makeMessage("assistant", said, "text")]);
            speak(said);
            setAgentBusy(false);
            setProgress(null);
            return;
          }
        } catch {
          /* fall through to the AI */
        }
      }
      // Phrases it learned from earlier AI answers are handled here too.
      const learnedReply = await tryShortcut(text, { kv, confirm: confirmWithUser, originMessageId: userMessage.id });
      if (learnedReply) {
        markTurn("shortcut");
        const saidLearned = dressLocal(learnedReply);
        setMessages((cur) => [...cur, makeMessage("assistant", saidLearned, "text")]);
        speak(saidLearned);
        setAgentBusy(false);
        setProgress(null);
        return;
      }
      // Diablo's own knowledge: answers it has learned and trusts are given here, with no AI and no internet.
      void brainFeedback(text);
      const known = (await personalAnswer(text)) ?? (await recallPersonal(text)) ?? (await brainAnswer(text));
      if (known) {
        setMessages((cur) => [...cur, makeMessage("assistant", known, "text")]);
        speak(known);
        setAgentBusy(false);
        setProgress(null);
        return;
      }
    }
    try {
      const priv = mode === "private";
      // Hard questions (and "think hard about ...") get the slower, careful method: plan, exact sums, solve, check.
      if (atts.length === 0 && !priv && !docChatRef.current) {
        const hard = await thinkWanted(text);
        if (hard) {
          const before = hard.fresh ? null : await findSolved(hard.question);
          if (before) {
            markTurn("ai");
            setMessages((cur) => [...cur, makeMessage("assistant", before, "text")]);
            speak(before);
            return;
          }
          setProgress("Thinking hard…");
          const thought = await runThink(hard.question, (t) => setProgress(`Thinking hard: ${t}`), hard.second);
          if (turnId.current !== myTurn) return;
          if (thought) {
            const finalHard = checkedAnswer(thought.text, []);
            if (!signal(text)) markTurn(thought.solvedId ? `solved:${thought.solvedId}` : "ai");
            setMessages((cur) => [...cur, makeMessage("assistant", finalHard, "text")]);
            speak(finalHard);
            return;
          }
        }
      }
      const memoryLines = priv ? [] : [...(await selectMemoryLines(kv, text).catch(() => [] as string[])), ...(await personalLines(text)), ...lessonLines(await loadLessons(kv), text), ...(await usualLines()).slice(0, 2), ...(await evidenceMemoryLines(text)), ...(await materialLines(text))].slice(0, 16);
      const history = toWireHistory(priv ? [userMessage] : historyFor(messagesRef.current, userMessage));
      const doc = !priv ? docChatRef.current : null;
      let sendAtts = atts;
      if (doc) {
        const q = pagesForQuestion(doc.pages, doc.label, text);
        sendAtts = [...atts, { kind: "text", name: doc.name, mime: "text/plain", text: `${docChatNote(doc.name, doc.label, q.used, q.total)}\n\n${q.text}` }];
      }
      if (sendAtts.length) {
        const last = history[history.length - 1];
        if (last && last.role === "user") history[history.length - 1] = { ...last, attachments: sendAtts };
      }
      // Spoken updates while something is slow ("One moment. Opening the zip."). Each step starts a short timer; the next step
      // or the end of the turn cancels it, so only steps that really take a while are spoken about. At most twice per request.
      let narrated = 0;
      let narrTimer: ReturnType<typeof setTimeout> | null = null;
      const stopNarration = () => {
        if (narrTimer) clearTimeout(narrTimer);
        narrTimer = null;
      };
      const narrateStep = (p: { phase: "thinking" | "tool"; label?: string }) => {
        stopNarration();
        if (!settingsRef.current.speakReplies && !conversationRef.current) return;
        const plan = narrationPlan(p.phase, p.label, narrated);
        if (!plan) return;
        narrTimer = setTimeout(() => {
          narrTimer = null;
          void import("@/lib/reader").then((r) => {
            if (r.readerStatus().state === "playing") return;
            narrated++;
            voiceNow.current = voiceSettings(settingsRef.current.personaStyle, settingsRef.current.deeperVoice);
            Speech.speak(plan.line, { language: "en-US", rate: voiceNow.current.rate, pitch: voiceNow.current.pitch });
          }).catch(() => undefined);
        }, plan.delayMs);
      };
      const allowedNow = allowedToolsFor(settingsRef.current.enabledSkills);
      const browsing = allowedNow.includes("browser_click") && (browser.get().tabs.length > 0 || /\b(browser|website|web ?site|webpage|online|price|prices|cheapest|compare|research|amazon|jumia|konga|google|youtube|[a-z0-9-]+\.(com|org|net|ng|io))\b/i.test(text));
      const turnCap = modeSteps(mode, turnSteps(settingsRef.current.effort, browsing && !priv, settingsRef.current.browserStepCap));
      if (browsing && !priv) browser.beginTask(turnCap);
      void noteAI(turnId.current);
      const result = await runAgentTurn({
        maxSteps: turnCap,
        isCancelled: () => browser.isStopped(),
        history,
        step: async (input) => {
          const direct = await directStep(input, { ...settingsRef.current, defaultProvider: modeProvider(mode, configured, settingsRef.current.defaultProvider) }, announceSwitch);
          if (direct) return direct;
          if (!HAS_BACKEND) throw new Error(NEED_KEY_MESSAGE);
          return (await agentMutation.mutateAsync(
            input as Parameters<typeof agentMutation.mutateAsync>[0],
          )) as AgentStepResult;
        },
        deviceContext: { kv, originMessageId: userMessage.id, confirm: confirmWithUser },
        memoryLines,
        allowedTools: priv ? [] : allowedToolsFor(settingsRef.current.enabledSkills),
        skillLines: priv ? [] : skillPrompt(settingsRef.current.enabledSkills),
        aboutLines: priv ? [] : aboutLinesFor({ here: "phone", paired: hasLink() && getLinkConfig().peers.length > 0, text }),
        personaLines: priv ? [] : [primeDirectiveLine(), ...instructionLine(settingsRef.current.customInstructions), ...personaPromptLines(settingsRef.current.personaStyle, settingsRef.current.personaAddress, lastAssistantReply())],
        onProgress: (p) => (touchTurn.current?.(), narrateStep(p), setProgress(p.phase === "tool" ? `${p.label}…` : waitingLine(settingsRef.current.personaStyle, settingsRef.current.personaAddress))),
      }).finally(stopNarration);
      // This turn was given up on (Stop, or too slow): a late answer must not appear now, or the question would be answered twice.
      if (turnId.current !== myTurn) return;
      void recordActivity(kv, result.trace);
      if (atts.length === 0) {
        void recordLearning(text, result.executed);
        if (!priv) void fuseWithAI(text, result.executed);
        if (result.executed.length === 0 && result.trace.length === 0) void cacheAnswer(text, result.text);
        if (result.executed.length === 0 && result.trace.length === 0) void brainLearn(text, result.text, lastProvider() ?? "backend");
      }
      // If the AI said "I can't" about something Diablo can do, point to the real feature instead, and note the miss.
      const fixed = atts.length === 0 && !priv && result.executed.length === 0 ? fixRefusal(text, result.text) : null;
      const finalText = checkedAnswer(fixed ?? result.text, result.executed);
      if (!signal(text)) markTurn("ai");
      const reply = makeMessage("assistant", finalText, "text");
      setMessages((cur) => [...cur, reply]);
      speak(finalText);
    } catch (error) {
      if (turnId.current !== myTurn) return;
      // The user pressed Stop in the browser: end quietly, no error and no offline fallback.
      if (browser.isStopped() || (error instanceof Error && error.message === "Cancelled")) {
        addMessage("assistant", "Stopped. Tell me when you want me to carry on.", "text");
        setVoiceState("idle");
        return;
      }
      // The AI could not be reached (offline, no key, rate limited): try what the phone can do by itself.
      let handled = false;
      if (atts.length === 0) {
        try {
          const reply = await runOffline(parseOffline(text), { kv, confirm: confirmWithUser, originMessageId: userMessage.id });
          if (reply) {
            const said = dressLocal(reply);
            setMessages((cur) => [...cur, makeMessage("assistant", said, "text")]);
            speak(said);
            handled = true;
          }
        } catch {
          /* report the original problem below */
        }
      }
      // No online AI: the free local AI on the paired PC can still answer a plain question.
      if (!handled && atts.length === 0 && text.trim().length >= 3) {
        try {
          const { askPcLocal } = await import("@/lib/pc-link");
          const local = await askPcLocal(text);
          if (local) {
            const reply = `I couldn't reach the online AI, so I asked the AI on your PC.\n\n${local}`;
            setMessages((cur) => [...cur, makeMessage("assistant", reply, "text")]);
            speak(local);
            handled = true;
          }
        } catch { /* fall through */ }
      }
      if (!handled) {
        const base = friendlyError(errorMessage(error, "Something went wrong. Please try again."));
        const unreachable = /reach|network|connection|rate limit|rate-limit|timed out|try again/i.test(base) && !/add an ai provider/i.test(base);
        if (atts.length === 0 && unreachable && text.trim().length >= 3) {
          const earlier = await cachedAnswer(text).catch(() => null);
          if (earlier) {
            const reply = `I can't reach the AI right now, but when you asked this before (${earlier.date}), I said:\n\n${earlier.answer}`;
            const said = dressLocal(reply);
            setMessages((cur) => [...cur, makeMessage("assistant", said, "text")]);
            speak(said);
          } else {
            const retrying = Boolean(retryMeta.current);
            const saved = await enqueueQuestion(text, retryMeta.current).catch(() => "full" as const);
            if (!retrying) addMessage(
              "assistant",
              saved === "saved"
                ? `I can't reach the AI right now, so I've saved your question and will answer it when I'm back online.\n\n${OFFLINE_HINT}`
                : `${base}\n\n${OFFLINE_HINT}`,
              "error",
            );
          }
        } else {
          addMessage("assistant", atts.length === 0 && /reach|network|connection|add an ai provider/i.test(base) ? `${base}\n\n${OFFLINE_HINT}` : base, "error");
        }
        setVoiceState("idle");
      }
    } finally {
      browser.endTask();
      // A turn that was already given up on must not switch off the busy state of a newer one.
      if (turnId.current === myTurn) {
        setAgentBusy(false);
        setProgress(null);
      }
    }
  };

  /** Runs a turn so that Stop, or three minutes without an answer, always gives the app back to the person. */
  // Big jobs: "do A, then B, then C" is shown as a plan and done one step at a time, each as if you had said it alone.
  const jobStop = useRef(false);
  const jobRunning = useRef(false);
  const runJob = async (steps: string[], from: number, kind: "text" | "voice") => {
    jobRunning.current = true;
    jobStop.current = false;
    let done = from;
    try {
      for (let i = from; i < steps.length && !jobStop.current; i++) {
        await runTurn(steps[i], kind, true);
        if (jobStop.current) break;
        done = i + 1;
        await stepDone(done);
      }
    } finally { jobRunning.current = false; }
    const job = await endJob(jobStop.current ? "stopped" : "finished", done);
    if (job) addMessage("assistant", finishText(job), "text");
  };
  const runTurn = async (text: string, kind: "text" | "voice", inJob = false) => {
    if (!inJob && jobRunning.current && isStopJob(text)) { jobStop.current = true; addMessage("assistant", "Okay. I will stop the plan after this step.", "text"); return; }
    if (!inJob && attachmentsRef.current.length === 0 && !jobRunning.current) {
      if (isResumeJob(text)) {
        const job = await reopenJob();
        if (resumable(job)) { addMessage("user", text, kind); addMessage("assistant", `Carrying on from step ${job.done + 1} of ${job.steps.length}.`, "text"); setDraft(""); void runJob(job.steps, job.done, kind); return; }
      }
      const plan = planJob(text);
      if (plan) {
        setDraft("");
        addMessage("user", text, kind);
        addMessage("assistant", planText(plan.steps), "text");
        await startJob(plan.steps);
        void runJob(plan.steps, 0, kind);
        return;
      }
    }
    const myTurn = ++turnId.current;
    if (!retryMeta.current) void dropPendingQuestion(text); // asked again by hand: the saved copy would only answer it twice
    void noteTurn(myTurn);
    const { result, stop, touch } = guardTurn(runTurnInner(text, kind));
    stopNow.current = stop;
    touchTurn.current = touch;
    const r = await result;
    if (stopNow.current === stop) stopNow.current = null;
    if (r.ok && !inJob && turnId.current === myTurn && attachmentsRef.current.length === 0) void nextStepOffer().then((m) => { if (m) addMessage("assistant", m, "text"); });
    if (!r.ok && turnId.current === myTurn) {
      turnId.current += 1; // the old work is ignored from here on
      browser.stopTask();
      stopSpeaking();
      setAgentBusy(false);
      setProgress(null);
      setVoiceState("idle");
      addMessage("assistant", r.reason === "stopped" ? "Stopped. Tell me when you want me to carry on." : "That took too long, so I stopped waiting. Nothing more will happen from it. You can try again or ask differently.", r.reason === "stopped" ? "text" : "error");
    }
  };

  // Questions saved while offline are answered once the AI is reachable again.
  const retryMeta = useRef<import("@/lib/pending").Pending | null>(null);
  const runTurnRef = useRef(runTurn);
  runTurnRef.current = runTurn;
  const idleRef = useRef(true);
  idleRef.current = !agentBusy && !ringing && voiceState === "idle" && !pending;
  useEffect(() => {
    let alive = true;
    const drain = async () => {
      if (!alive || !idleRef.current) return;
      if ((await pendingCount().catch(() => 0)) === 0) return;
      if (!(await isOnline())) return;
      const p = await takePending().catch(() => null);
      if (!p) return;
      if (!idleRef.current || !alive) {
        await restorePending({ ...p, tries: Math.max(0, p.tries - 1) });
        return;
      }
      retryMeta.current = p;
      try {
        await runTurnRef.current(p.text, "text");
      } finally {
        retryMeta.current = null;
      }
    };
    void refreshRates();
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") {
        void refreshRates();
        setTimeout(() => void drain(), 2000);
      }
    });
    const timer = setInterval(() => void drain(), 90_000);
    const first = setTimeout(() => void drain(), 6000);
    return () => {
      alive = false;
      sub.remove();
      clearInterval(timer);
      clearTimeout(first);
    };
  }, []);

  // The chat library: keep today's file in the user's chosen folder up to date (quietly, a few seconds after changes).
  useEffect(() => {
    if (!hydrated || messages.length === 0) return;
    const t = setTimeout(() => {
      void chatFolder().then((dir) => {
        if (dir) void saveToday(messages);
      });
    }, 5000);
    return () => clearTimeout(t);
  }, [messages, hydrated]);

  const sendCurrentInput = () => {
    const clean = draft.trim();
    if ((!clean && attachmentsRef.current.length === 0) || isBusy) return;
    void runTurn(clean, "text");
  };

  const addAttachment = async (pick: () => Promise<Attachment | null>) => {
    try {
      const a = await pick();
      if (!a) return;
      setAttachments((cur) => (cur.length >= 4 ? cur : [...cur, a]));
    } catch (error) {
      appAlert("Couldn't attach that", error instanceof PickError ? error.message : "Something went wrong while opening the file.");
    }
  };

  const [attachSheetOpen, setAttachSheetOpen] = useState(false);
  // Hardware Back closes the top-most open panel instead of leaving the app. It is registered once and reads the
  // latest state from a ref; panels with their own Back handling (Files, Notes on this phone, Browser) register later or
  // report nothing open here, so they keep first say.
  const backClosers = useRef<Array<() => void>>([]);
  const lastBack = useRef(0);
  const otherScreenOpen = useRef(false);
  otherScreenOpen.current = filesOpen || devNotesOpen || videosOpen || peopleOpen || linkOpen || displayOpen;
  backClosers.current = [
    sharePayload ? () => closeShare() : null,
    infoPage ? () => { setInfoPage(null); setNewReleases([]); } : null,
    attachSheetOpen ? () => setAttachSheetOpen(false) : null,
    pdfMakerOpen ? () => { setPdfMakerOpen(false); setPdfMakerInitial(undefined); } : null,
    inboxOpen ? () => finishChild(() => setInboxOpen(false)) : null,
    notesOpen ? () => finishChild(() => setNotesOpen(false)) : null,
    meterOpen ? () => setMeterOpen(false) : null,
    devicesOpen ? () => setDevicesOpen(false) : null,
    activityOpen ? () => setActivityOpen(false) : null,
    securityOpen ? () => setSecurityOpen(false) : null,
    chatsOpen ? () => setChatsOpen(false) : null,
    modeSheetOpen ? () => setModeSheetOpen(false) : null,
    pickOpen ? () => setPickOpen(false) : null,
    cardView ? () => setCardView(null) : null,
    actionMsg ? () => setActionMsg(null) : null,
    alarmsOpen ? () => setAlarmsOpen(false) : null,
    googleOpen ? () => finishChild(() => setGoogleOpen(false)) : null,
    builderOpen ? () => setBuilderOpen(false) : null,
    skillsOpen ? () => setSkillsOpen(false) : null,
    providersOpen ? () => setProvidersOpen(false) : null,
    effortOpen ? () => finishChild(() => setEffortOpen(false)) : null,
    sizeOpen ? () => finishChild(() => setSizeOpen(false)) : null,
    scoutOpen ? () => finishChild(() => setScoutOpen(false)) : null,
    searchOpen ? () => setSearchOpen(false) : null,
    voicePanelOpen ? () => setVoicePanelOpen(false) : null,
    dataPanelOpen ? () => setDataPanelOpen(false) : null,
    menuOpen ? () => setMenuOpen(false) : null,
  ].filter((x): x is () => void => !!x);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      const top = backClosers.current[0];
      if (top) {
        top();
        return true;
      }
      // On the chat itself: ask for a second press so a slip doesn't drop you out of the app.
      if (otherScreenOpen.current) return false;
      const now = Date.now();
      if (now - lastBack.current < 2000) return false;
      lastBack.current = now;
      if (Platform.OS === "android") ToastAndroid.show("Press back again to exit", ToastAndroid.SHORT);
      return true;
    });
    return () => sub.remove();
  }, []);
  const addFiles = async () => {
    try {
      const room = 4 - attachments.length;
      const { attachments: added, problems } = await pickDocuments(room);
      if (added.length) setAttachments((cur) => [...cur, ...added].slice(0, 4));
      if (problems.length) appAlert(added.length ? "Some files were left out" : "Couldn't attach that", problems.join("\n\n"));
    } catch (error) {
      appAlert("Couldn't attach that", error instanceof PickError ? error.message : "Something went wrong while opening the file.");
    }
  };
  const chooseAttach = (c: AttachChoice) => {
    setAttachSheetOpen(false);
    if (c === "mode") setModeSheetOpen(true);
    else if (c === "pdf-maker") setPdfMakerOpen(true);
    else if (attachments.length >= 4) appAlert("Four files at most", "Remove one first, or send this message and attach more in the next one.");
    else if (c === "gallery") void addAttachment(() => pickImage(false));
    else if (c === "camera") void addAttachment(() => pickImage(true));
    else if (c === "phone") { setPickMode("attach"); setPickOpen(true); }
    else if (c === "docchat") { setPickMode("doc"); setPickOpen(true); }
    else void addFiles();
  };
  const openAttachMenu = () => setAttachSheetOpen(true);
  const [quickOpen, setQuickOpen] = useState(false);
  // App lock: ask for the phone's fingerprint or PIN at start and after being away 30 seconds.
  const [appLocked, setAppLocked] = useState(false);
  useEffect(() => {
    let leftAt: number | null = null;
    void lockEnabled().then((on) => on && setAppLocked(true));
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "background") leftAt = Date.now();
      else if (st === "active" && leftAt !== null) {
        const t = leftAt;
        leftAt = null;
        void lockEnabled().then((on) => needsLock(on, t, Date.now()) && setAppLocked(true));
      }
    });
    return () => sub.remove();
  }, []);
  // Long-press shortcuts on the Diablo icon: open the matching screen (cold start or already open).
  const shortcutRun = useRef<(k: ShortcutKind) => void>(() => undefined);
  shortcutRun.current = (k) => {
    if (k === "notes") setNotesOpen(true);
    else if (k === "alarm") setAlarmsOpen(true);
    else if (k === "files") setFilesOpen(true);
    else if (hasLink()) openPhone(chat.paired ? "phone" : "add");
  };
  useEffect(() => {
    const check = () => void takeShortcut().then((k) => (k ? shortcutRun.current(k) : undefined));
    check();
    return onShortcut(check);
  }, []);
  const quick = (run: () => void) => { setQuickOpen(false); run(); };
  const deletePath = (path: string, name: string) =>
    appAlert("Delete?", `“${name}” will go to the recycle folder, where it stays for 30 days.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => { const r = trashItem(path); addMessage("assistant", r.ok ? `Moved “${name}” to the recycle folder.` : r.error ?? "That did not work.", "text"); } },
    ]);
  const noteCard = async (title: string, act: "open" | "phone") => {
    if (act === "open") return setNotesOpen(true);
    const n = (await loadNotes(kv)).find((x) => !x.deletedAt && (x.title ?? x.text.split("\n")[0]) === title);
    if (!n || n.private) return setNotesOpen(true);
    void markUsed("phone");
    linkKeep.current = false;
    setLinkStart(undefined);
    setLinkPending({ text: n.text, subject: title, files: [] });
    setLinkOpen(true);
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
      const info = await FileSystem.getInfoAsync(uri);
      if (!info.exists) throw new Error("The recording file is missing. Please record again.");
      logVoice({ stage: "read", ok: true, bytes: "size" in info ? Number(info.size) : undefined });
      stage = "transcribe";
      const readBase64 = async () => {
        const data = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        return data;
      };
      let rawText: string;
      const direct = await directTranscribe(uri, readBase64, settingsRef.current, announceSwitch);
      if (direct !== null) {
        rawText = direct;
      } else if (HAS_BACKEND) {
        const base64 = await readBase64();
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
      // Nothing is sent yet: the words go into the message box, where they can be edited or added to.
      setDraft((d) => appendTranscript(d, text));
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
    if (nativeSession.current) {
      // Android's recogniser finishes by itself and reports through the callbacks.
      setVoiceState("processing");
      setProgress("Finishing…");
      nativeSession.current.stop();
      return;
    }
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
    const carry = ""; // words from earlier voice notes stay in the message box, so a new note is simply added after them
    setVoiceError(null);
    setPending(null);
    setCountdown(null);
    if (settingsRef.current.voiceInput === "device") {
      if (nativeSttAvailable()) {
        try {
          setLivePartial("");
          const session = await startNativeStt({
            patientMs: conversationRef.current ? undefined : settingsRef.current.voiceSilenceSeconds * 1000,
            onPartial: (t) => setLivePartial(t),
            onFinal: (t) => {
              nativeSession.current = null;
              setLivePartial("");
              setRecordingSeconds(0);
              setProgress(null);
              logVoice({ stage: "transcribe", ok: true });
              missedTurns.current = 0;
              if (conversationRef.current) {
                // Hands-free: the pause after you finish talking is the "send" signal.
                setVoiceState("idle");
                void sendVoiceText(carry ? `${carry} ${t}` : t);
                return;
              }
              setDraft((d) => appendTranscript(d, t));
              setVoiceState("idle");
            },
            onError: (message, code) => {
              nativeSession.current = null;
              setLivePartial("");
              setRecordingSeconds(0);
              setProgress(null);
              logVoice({ stage: "transcribe", ok: false, reason: code });
              if (conversationRef.current) {
                const silent = code === "no-speech" || code === "speech-timeout" || code === "aborted";
                const blocked = code === "not-allowed" || code === "service-not-allowed" || code === "language-not-supported";
                missedTurns.current += 1;
                logVoice({ stage: "conversation", ok: false, reason: `retry ${missedTurns.current}: ${code}` });
                if (blocked || missedTurns.current >= (silent ? 3 : 4)) {
                  setConversation(false);
                  setVoiceState("idle");
                  addMessage(
                    "assistant",
                    blocked || !silent
                      ? `Conversation mode stopped: ${message}`
                      : "I didn't hear anything for a while, so I paused conversation mode. Tap the headset to continue.",
                    "error",
                  );
                } else {
                  setVoiceState("idle");
                  setConvTick((t) => t + 1); // listen again shortly
                }
                return;
              }
              if (carry) setPending({ text: carry });
              showVoiceError("Couldn't hear you", message, false);
            },
          });
          if (session) {
            nativeSession.current = session;
            setRecordingSeconds(0);
            setVoiceState("listening");
          }
        } catch (error) {
          const message = errorMessage(error, "Android voice recognition could not start.");
          logVoice({ stage: "record", ok: false, reason: message });
          showVoiceError("Couldn't start listening", message, false);
        }
        return;
      }
      if (configured.length === 0 && !HAS_BACKEND) {
        showVoiceError(
          "Voice recognition unavailable",
          "This phone has no Android speech service available. Install or update the Google app, then try again, or save a Groq/Mistral/OpenRouter key and turn off Android voice recognition in Voice settings.",
          false,
        );
        return;
      }
      // Otherwise fall through to cloud transcription.
    }
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        logVoice({ stage: "permission", ok: false, reason: "microphone permission denied" });
        showVoiceError(
          "Microphone blocked",
          "Diablo AI needs microphone permission. Allow it in Android Settings > Apps > Diablo AI > Permissions, then try again.",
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

  const sendVoiceText = async (text: string) => {
    logVoice({ stage: "send", ok: true });
    if (conversationRef.current && /^(stop|end|exit|quit) (the )?(conversation|listening)\b|^(goodbye|good bye|that'?s all|bye)\b/i.test(text.trim())) {
      addMessage("user", text, "voice");
      setConversation(false);
      addMessage("assistant", "Okay, conversation mode is off. Tap the mic whenever you want to talk.");
      return;
    }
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

  const submitPending = async () => {
    if (!pending) return;
    const text = pending.text.trim();
    if (!text) return;
    setPending(null);
    setCountdown(null);
    void discardRecording();
    await sendVoiceText(text);
  };

  // --- Conversation mode: after Diablo finishes speaking, listen again on its own ---------
  useEffect(() => {
    if (!conversation) {
      void deactivateKeepAwake("diablo-conversation").catch(() => undefined);
      return;
    }
    void activateKeepAwakeAsync("diablo-conversation").catch(() => undefined);
    return () => {
      void deactivateKeepAwake("diablo-conversation").catch(() => undefined);
    };
  }, [conversation]);

  useEffect(() => {
    let away: ReturnType<typeof setTimeout> | null = null;
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") {
        if (away) clearTimeout(away);
        away = null;
        try { nativeAlarm()?.unmuteBeeps(); } catch { /* optional */ }
        return;
      }
      // Permission pop-ups and the speech service can blink the app away for a moment; only stop if it stays away.
      if (conversationRef.current && !away) {
        away = setTimeout(() => {
          away = null;
          if (!conversationRef.current) return;
          logVoice({ stage: "conversation", ok: false, reason: "app left the screen" });
          setConversation(false);
          nativeSession.current?.abort();
          nativeSession.current = null;
          setVoiceState((v) => (v === "listening" ? "idle" : v));
          addMessage("assistant", "Conversation mode turned off because Diablo AI left the screen.");
        }, 5000);
      }
    });
    return () => {
      if (away) clearTimeout(away);
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (!conversation) return;
    if (voiceState !== "idle" || pending || voiceError || agentBusy || ringing || menuOpen || providersOpen || skillsOpen || googleOpen || builderOpen || alarmsOpen || voicePanelOpen || dataPanelOpen || activityOpen || securityOpen || chatsOpen || pickOpen || cardView || scoutOpen || searchOpen || notesOpen || filesOpen || devNotesOpen || videosOpen || peopleOpen || linkOpen || displayOpen || inboxOpen || pdfMakerOpen || infoPage) return;
    // Give the speaker a moment to release the audio so the recogniser can start cleanly.
    const t = setTimeout(() => {
      if (conversationRef.current) {
        logVoice({ stage: "conversation", ok: true, reason: "listening again" });
        void startRecording();
      }
    }, missedTurns.current > 0 ? 1500 : 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation, convTick, voiceState, pending, voiceError, agentBusy, ringing, menuOpen, providersOpen, skillsOpen, googleOpen, builderOpen, alarmsOpen, voicePanelOpen, dataPanelOpen, activityOpen, securityOpen, chatsOpen, pickOpen, cardView, scoutOpen, searchOpen, notesOpen, filesOpen, devNotesOpen, videosOpen, peopleOpen, linkOpen, displayOpen, inboxOpen, pdfMakerOpen, infoPage]);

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
  // --- Alarms: open the talking alarm when a notification fires or is tapped --------
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Notifications = require("expo-notifications");
      Notifications.setNotificationHandler({
        handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
      });
      void ensureAlarmChannel().catch(() => undefined);
      void pruneOldAlarms(kv);
      void import("@/lib/suggest").then((m) => m.maybeSuggest()).then((tip) => {
        if (tip) setMessages((cur) => [...cur, makeMessage("assistant", tip, "text")]);
      }).catch(() => undefined);
      // The daily price watch was removed: cancel its old 8:00 reminder if this phone still has it.
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        void require("expo-notifications").cancelScheduledNotificationAsync("diablo-monitor-daily").catch(() => undefined);
      } catch {
        /* nothing to cancel */
      }
      // After an update Android can switch "show alarm on lock screen" off again. Ask once per version, with one tap to the right page.
      void (async () => {
        try {
          const n = nativeAlarm();
          const ver = Constants.expoConfig?.version ?? "";
          if (!n || n.canUseFullScreen() || !ver) return;
          if ((await kv.getItem("diablo.lockprompt.v1")) === ver) return;
          const { loadAlarms } = await import("@/lib/alarm-store");
          if (!(await loadAlarms(kv)).some((a) => a.enabled)) return;
          await kv.setItem("diablo.lockprompt.v1", ver);
          appAlert("Switch on lock-screen alarms", "Diablo was updated, and Android turns this off after updates. Tap Open, then switch it on so your alarm can show over the lock screen.", [
            { text: "Later", style: "cancel" },
            { text: "Open", onPress: () => n.openFullScreenSettings() },
          ]);
        } catch {
          /* optional */
        }
      })();
      void import("@/lib/phone-control").then((m) => {
        m.purgeOldRecycle();
        void import("@/lib/free-phone").then((f) => f.purgeExpired()).catch(() => undefined);
        void import("@/lib/google-backup").then((g) => g.maybeAutoBackup()).catch(() => undefined);
        return m.startIndexIfAllowed();
      }).catch(() => undefined);
      setAlarmSettingsProvider(() => settingsRef.current);
      void import("@/lib/alarm-style").then((m) => m.alarmStartupCheck()).then((notice) => {
        if (notice) setMessages((cur) => [...cur, makeMessage("assistant", notice, "text")]);
      }).catch(() => undefined);
      void loadAlarms(kv).then((list) => refreshNativeLines(list));
      const ring = async (data: unknown) => {
        const id = (data as { alarmId?: string } | null)?.alarmId;
        if (!id || ringingRef.current) return;
        const found = (await loadAlarms(kv)).find((a) => a.id === id);
        if (found) setRinging(found);
      };
      const remind = (data: unknown) => {
        const tid = (data as { reminderTaskId?: string } | null)?.reminderTaskId;
        if (tid === undefined) return;
        void import("@/lib/reminder-checkin").then((m) => m.reminderCheckIn(kv, tid, (t) => setMessages((cur) => [...cur, makeMessage("assistant", t, "text")])));
      };
      void import("@/lib/reminder-checkin").then((m) => m.reminderStartup(kv)).then((notice) => {
        if (notice) setMessages((cur) => [...cur, makeMessage("assistant", notice, "text")]);
      }).catch(() => undefined);
      // Diablo speaks up (rarely) when something is wrong. Waits a little so the sync and the checks have run.
      setTimeout(() => {
        void import("@/lib/watchdog").then((m) => m.watchdogNotices(kv)).then((list) => {
          if (list.length) setMessages((cur) => [...cur, ...list.map((n) => makeMessage("assistant", n.text, "text"))]);
        }).catch(() => undefined);
      }, 20_000);
      const sub1 = Notifications.addNotificationReceivedListener((n: any) => void ring(n.request?.content?.data));
      const sub2 = Notifications.addNotificationResponseReceivedListener((r: any) => {
        void ring(r.notification?.request?.content?.data);
        remind(r.notification?.request?.content?.data);
      });
      void Notifications.getLastNotificationResponseAsync?.().then((r: any) => {
        if (r) {
          void ring(r.notification?.request?.content?.data);
          remind(r.notification?.request?.content?.data);
        }
      });
      cleanup = () => {
        sub1.remove();
        sub2.remove();
      };
    } catch {
      /* notifications unavailable: alarms simply won't ring */
    }
    return () => cleanup?.();
  }, []);

  const endAlarm = async (alarm: AlarmItem, snoozeMinutes?: number) => {
    setRinging(null);
    await silenceAlarm(alarm).catch(() => undefined);
    await finishAlarm(kv, alarmScheduler, alarm.id).catch(() => undefined);
    if (snoozeMinutes) {
      const r = await createAlarm(kv, alarmScheduler, { minutesFromNow: snoozeMinutes, label: alarm.label });
      addMessage("assistant", r.ok ? `Snoozed for ${snoozeMinutes} minutes.` : `I couldn't snooze: ${r.error}`);
    }
  };

  const renderMenuItem = (item: (typeof menuItems)[number]) => (
                <Pressable android_disableSound
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  onPress={() => selectMenuItem(item.id)}
                  style={[
                    styles.menuItem,
                    selectedMenu === item.id && styles.menuItemSelected,
                  ]}
                >
                  <MenuIcon id={item.id} icon={item.icon} size={30} />
                  <Text style={styles.menuLabel}>{item.label}</Text>
                </Pressable>
  );

  const selectMenuItem = (item: MenuItem) => {
    returnTo.current = null;
    void noteUsed(item);
    setSelectedMenu(item);
    setMenuOpen(false);
    if (item === "model") {
      setProvidersOpen(true);
    } else if (item === "skills") {
      setSkillsOpen(true);
    } else if (item === "google") {
      setGoogleOpen(true);
    } else if (item === "devices") {
      openPhone("phone");
    } else if (item === "browser") {
      if (browser.get().tabs.length === 0) browser.open(HOME_URL);
      else browser.show();
    } else if (item === "voice") {
      setVoicePanelOpen(true);
    } else if (item === "textsize") {
      setSizeOpen(true);
    } else if (item === "effort") {
      setEffortOpen(true);
    } else if (item === "scout") {
      setScoutOpen(true);
    } else if (item === "search") {
      setSearchOpen(true);
    } else if (item === "alarms") {
      setAlarmsOpen(true);
    } else if (item === "chats") {
      setChatsOpen(true);
    } else if (item === "datause") {
      setMeterOpen(true);
    } else if (item === "builder") {
      setBuilderOpen(true);
    } else if (item === "wifidevices") {
      setDevicesOpen(true);
    } else if (item === "activity") {
      setActivityOpen(true);
    } else if (item === "security") {
      setSecurityOpen(true);
    } else if (item === "notes") {
      setNotesOpen(true);
    } else if (item === "files") {
      setFilesOpen(true);
    } else if (item === "devnotes") {
      setDevNotesOpen(true);
    } else if (item === "videos") {
      setVideosOpen(true);
    } else if (item === "saved") {
      setDevNotesOpen(true);
    } else if (item === "people") {
      setPeopleOpen(true);
    } else if (item === "display") {
      setDisplayOpen(true);
    } else if (item === "inbox") {
      setInboxOpen(true);
    } else if (item === "whatsnew") {
      setInfoPage("whatsnew");
    } else if (item === "guide") {
      setInfoPage("guide");
    } else if (item === "data") {
      setDataPanelOpen(true);
    } else if (item === "about") {
      const version = Constants.expoConfig?.version ?? "unknown";
      const info = () => {
        const fails = recentVoiceDiagnostics().filter((d) => !d.ok).slice(0, 5).map((d) => `${d.stage}: ${d.reason ?? "failed"}`);
        return [
          `Diablo AI ${version}`,
          `Android ${String(Platform.Version)}`,
          `Skills on: ${settingsRef.current.enabledSkills.join(", ") || "none"}`,
          `Provider: ${settingsRef.current.defaultProvider}`,
          `Recent voice problems: ${fails.length ? fails.join(" | ") : "none"}`,
        ].join("\n");
      };
      appAlert(
        `About Diablo AI ${version}`,
        "A voice-first Android assistant. Your conversation, notes, tasks, memories and alarms stay on this phone. Replies come from the AI providers you add (Gemini, Groq, Mistral, OpenRouter), and Diablo AI switches between them if one is rate limited. Alarms, timers, conversions and simple commands work without internet.\n\nTesting? Tap “Copy tester info” and paste it when you report a problem. It contains no keys, chats or files.",
        [
          { text: "Tester guide", onPress: () => setInfoPage("guide") },
          { text: "Copy tester info", onPress: () => void copyText(info()) },
          { text: "Close", style: "cancel" },
        ],
      );
    }
  };

  if (!hydrated) {
    return (
      <ScreenContainer
        edges={["top", "left", "right", "bottom"]}
        safeAreaClassName="bg-[#F9F8F5]"
        containerClassName="bg-[#F9F8F5]"
      >
        <View className="flex-1" />
      </ScreenContainer>
    );
  }

  if (!started) {
    return (
      <ScreenContainer
        edges={["top", "left", "right", "bottom"]}
        safeAreaClassName="bg-[#F9F8F5]"
        containerClassName="bg-[#F9F8F5]"
      >
        <View className="flex-1 justify-between px-6 pb-8 pt-12">
          <View>
            <View className="mb-10 flex-row items-center gap-3">
              <View className="h-3 w-3 rounded-full bg-[#A31621]" />
              <Text className="text-sm font-semibold uppercase tracking-[2px] text-[#A31621]">
                Diablo AI
              </Text>
            </View>

            <Text className="max-w-sm text-5xl font-bold leading-[58px] text-[#1F1D1B]">
              Talk to your agent.
            </Text>
            <Text className="mt-5 max-w-sm text-lg leading-7 text-[#77736D]">
              A capable assistant designed around your voice, with text as a
              quiet backup.
            </Text>
          </View>

          <View>
            <View className="mb-8 rounded-[28px] border border-[#E7E4DE] bg-[#FFFFFF] p-5">
              <View className="mb-4 flex-row items-center justify-between">
                <Text className="text-base font-semibold text-[#1F1D1B]">
                  Ready when you are
                </Text>
              </View>
              <Text className="text-base leading-6 text-[#77736D]">
                Diablo needs a free AI key to think. After you tap Get Started, create one with these buttons, then paste it in the menu under AI providers.
              </Text>
              <KeyLinks />
            </View>

            <View className="mb-6 gap-2">
              {WELCOME_TIPS.map((t) => (
                <Text key={t} className="text-base leading-6 text-[#77736D]">{`• ${t}`}</Text>
              ))}
            </View>

            <Pressable android_disableSound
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
      safeAreaClassName="bg-[#F9F8F5]"
      containerClassName="bg-[#F9F8F5]"
    >
      <KeyboardAvoidingView
        className="flex-1"
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === "android" ? 12 : 0}
      >
        <View className="flex-1 px-5 pt-2">
          <View style={styles.header}>
            <Pressable android_disableSound
              accessibilityRole="button"
              accessibilityLabel="Open menu"
              hitSlop={8}
              onPress={() => setMenuOpen(true)}
              style={styles.headerIcon}
            >
              <MaterialIcons name="menu" size={26} color={LOOK.ink} />
            </Pressable>
            <View style={{ alignItems: "center", flex: 1 }}>
              <Text style={styles.headerTitle}>Diablo AI</Text>
              {isListening || (!isBusy && voiceState === "speaking") ? (
                <Text style={styles.headerStatus}>
                  {isListening ? `Listening ${recordingSeconds}s` : "Speaking…"}
                </Text>
              ) : null}
            </View>
            <View style={{ flexDirection: "row", gap: 2 }}>
            <Pressable android_disableSound
              accessibilityRole="button"
              accessibilityLabel="Search everything"
              hitSlop={6}
              onPress={() => setSearchOpen(true)}
              style={styles.headerIcon}
            >
              <MaterialIcons name="search" size={22} color={LOOK.ink} />
            </Pressable>
            <Pressable android_disableSound
              accessibilityRole="button"
              accessibilityLabel={conversation ? "Turn conversation mode off" : "Turn conversation mode on"}
              hitSlop={6}
              onPress={() => {
                missedTurns.current = 0;
                if (conversation) {
                  setConversation(false);
                  nativeSession.current?.abort();
                  nativeSession.current = null;
                  if (voiceState === "listening") setVoiceState("idle");
                } else if (!nativeSttAvailable() || settingsRef.current.voiceInput !== "device") {
                  appAlert(
                    "Conversation mode needs Android voice recognition",
                    "Turn on “Use Android voice recognition” in Menu > More settings > Voice settings (and make sure the Google app is installed), then try again.",
                  );
                } else {
                  logVoice({ stage: "conversation", ok: true, reason: "turned on" });
                  setConversation(true);
                }
              }}
              style={[styles.headerIcon, conversation && { backgroundColor: LOOK.accent }]}
            >
              <MaterialIcons name="headset-mic" size={22} color={conversation ? "#FFFFFF" : LOOK.ink} />
            </Pressable>
            {/* Never a clear-chat control: stops speech, or repeats the last reply. */}
            <Pressable android_disableSound
              accessibilityRole="button"
              accessibilityLabel={
                voiceState === "speaking" ? "Stop Diablo speaking" : "Repeat last reply"
              }
              hitSlop={6}
              onPress={() => {
                if (voiceState === "speaking") stopSpeaking();
                else repeatLastReply();
              }}
              style={styles.headerIcon}
            >
              <MaterialIcons
                name={voiceState === "speaking" ? "stop" : "volume-up"}
                size={22}
                color={LOOK.ink}
              />
            </Pressable>
            </View>
          </View>

          {configured.length > 0 || HAS_BACKEND ? <ChatSuggestions key={`${inboxOpen}-${scoutOpen}-${notesOpen}`} /> : null}

          <ChatList
            messages={shown}
            onLoadOlder={nextOlder >= 0 ? () => void loadOlder() : undefined}
            onActions={setActionMsg}
            onDeletePath={deletePath}
            onNoteCard={(t, a) => void noteCard(t, a)}
            onSendPath={hasLink() && chat.paired ? async (path, name) => {
              void markUsed("phone");
              const files = expandForSend([{ path, name, dir: false, size: await fileSizeOf(path) }]).files;
              linkKeep.current = true;
              setLinkStart(undefined);
              setLinkPending({ text: "", subject: "", files });
              setLinkOpen(true);
            } : undefined}
            pinnedIds={pinnedIds}
            onOpenPath={(path, name) => {
              if (docKind(name)) return setCardView({ kind: "doc", path, name });
              const k = kindOf({ name, dir: false });
              if (k === "image" || k === "video" || k === "audio") return setCardView({ kind: "media", path, name, items: [{ path, name }] });
              const r = openItem(path, false);
              if (!r.ok) appAlert("Can't open that", r.error ?? "No app on the phone can open it.");
            }}
            emptyState={
              <View style={{ paddingHorizontal: 2, paddingTop: 36 }}>
                <Text style={{ color: LOOK.ink, fontFamily: LOOK.serif, fontSize: 28, lineHeight: 36 }}>
                  {configured.length > 0 || HAS_BACKEND ? greetingText : "Welcome to Diablo AI"}
                </Text>
                <Text style={{ color: LOOK.muted, fontSize: 15, lineHeight: 22, marginTop: 10 }}>
                  {configured.length > 0 || HAS_BACKEND
                    ? "Talk to me with the microphone, or type below. Try “wake me at 6:30” or “what's on my tasks”."
                    : "First you need a free AI key. Create one with a button below, then open the menu, choose AI providers, paste it and tap Save."}
                </Text>
                {configured.length > 0 || HAS_BACKEND ? null : <KeyLinks />}
                {configured.length > 0 || HAS_BACKEND ? (
                  <View style={{ marginTop: 18 }}>
                    {chat.line ? <Text style={{ color: LOOK.soft, fontSize: 13, marginBottom: 10 }}>{chat.line}</Text> : null}
                    <Text style={{ color: LOOK.muted, fontSize: 12, fontWeight: "600", marginBottom: 8 }}>WHAT CAN I DO?</Text>
                    <View style={{ gap: 8 }}>
                      {(hasLink() && !chat.paired && chat.offersOn
                        ? [{ id: "add-phone", feature: "phone", text: "Add your other phone" }]
                        : []
                      ).map((e) => (
                        <Pressable key={e.id} accessibilityRole="button" onPress={() => openPhone("add")} style={styles.example}>
                          <MaterialIcons name="smartphone" size={18} color={LOOK.accent} />
                          <Text style={styles.exampleText}>Add your other phone, to send files, notes and links between them</Text>
                        </Pressable>
                      ))}
                      {pickExamples(usedFeatures, 3, Math.floor(Date.now() / 3_600_000)).map((e) => (
                        <Pressable key={e.id} accessibilityRole="button" onPress={() => { void markUsed(e.feature); setUsedFeatures((u) => [...u, e.feature]); setDraft(e.text); }} style={styles.example}>
                          <MaterialIcons name="chat-bubble-outline" size={18} color={LOOK.accent} />
                          <Text style={styles.exampleText}>“{e.text}”</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ) : null}
              </View>
            }
          >
            {progress ? (
              <View className="self-start px-2">
                <Text style={{ color: LOOK.muted, fontSize: 14 }}>{progress}</Text>
              </View>
            ) : null}
            {readAsk ? (
              <View className="flex-row items-center self-start px-2" style={{ gap: 8 }}>
                <Text style={{ color: LOOK.muted, fontSize: 14 }}>{ASK_LINE}</Text>
                <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Read it aloud" onPress={() => { const t = askRef.current?.text; endAsk(); if (t) readOut(t); }} style={{ alignItems: "center", height: 32, justifyContent: "center", width: 32 }}>
                  <MaterialIcons name="volume-up" size={20} color={LOOK.ink} />
                </Pressable>
              </View>
            ) : null}
          </ChatList>

          {saveFailed ? (
            <Text className="mb-2 text-xs text-[#B4233C]">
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

          {attachments.length > 0 ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 6 }}>
              {attachments.map((a, i) => (
                <Pressable
                  android_disableSound
                  key={`${a.name}-${i}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${a.name}`}
                  onPress={() => setAttachments((cur) => cur.filter((_, j) => j !== i))}
                  style={{ alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 999, flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 6 }}
                >
                  <MaterialIcons name={a.kind === "image" ? "image" : a.kind === "video" ? "movie" : "description"} size={16} color="#A31621" />
                  <Text style={{ color: "#1F1D1B", fontSize: 13, maxWidth: 170 }} numberOfLines={1}>{a.name}</Text>
                  <MaterialIcons name="close" size={16} color="#77736D" />
                </Pressable>
              ))}
            </View>
          ) : null}

          {docChat || docLoading ? (
            <View style={styles.docBanner}>
              <MaterialIcons name="menu-book" size={18} color={LOOK.accent} />
              <Text numberOfLines={1} style={styles.docText}>{docLoading ? "Reading the document…" : `Asking about ${docChat?.name}`}</Text>
              {docChat ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Stop asking about this document" hitSlop={10} onPress={() => setDocChat(null)}>
                  <MaterialIcons name="close" size={20} color={LOOK.muted} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {!kbOpen && !draft && !isBusy && !isListening && !pending && attachments.length === 0 && !docChat ? (
            <PhoneStrip
              state={chat}
              onOpen={() => openPhone("phone")}
              onOpenPanel={() => { linkKeep.current = false; setLinkPending(null); setLinkStart(undefined); setLinkOpen(true); }}
              onSendFile={(f) => {
                void markUsed("phone");
                const files = expandForSend([{ path: f.path, name: f.name, dir: false, size: f.size, modified: f.modified }]).files;
                linkKeep.current = true;
                setLinkStart(undefined);
                setLinkPending({ text: "", subject: "", files });
                setLinkOpen(true);
              }}
            />
          ) : null}

          {isListening ? (
            <View style={styles.liveBox}>
              <ScrollView style={{ maxHeight: 150 }} ref={liveScroll} onContentSizeChange={() => liveScroll.current?.scrollToEnd({ animated: false })} showsVerticalScrollIndicator={false}>
                <Text style={[styles.liveText, !livePartial && { color: LOOK.muted }]}>{livePartial || "Listening…"}</Text>
              </ScrollView>
            </View>
          ) : null}

          <View style={[styles.composer, { marginBottom: kbOpen || draft || isBusy || isListening || pending || attachments.length > 0 || docChat ? Math.max(insets.bottom, 8) : 8 }]}>
            <Pressable android_disableSound
              accessibilityRole="button"
              accessibilityLabel="Attach a photo, PDF or text file, or choose how Diablo answers"
              disabled={isBusy || isListening}
              hitSlop={6}
              onPress={openAttachMenu}
              onLongPress={() => setQuickOpen(true)}
              style={[styles.roundChip, { opacity: isBusy || isListening ? 0.4 : 1 }]}
            >
              <MaterialIcons name="add" size={24} color={LOOK.ink} />
            </Pressable>
            {askMode !== "auto" ? (
              <Pressable android_disableSound
                accessibilityRole="button"
                accessibilityLabel="Change how Diablo answers"
                disabled={isBusy || isListening}
                onPress={() => setModeSheetOpen(true)}
                style={[styles.roundChip, { backgroundColor: LOOK.accent }]}
              >
                <MaterialIcons name={ASK_MODES.find((m) => m.id === askMode)!.icon as keyof typeof MaterialIcons.glyphMap} size={18} color="#FFFFFF" />
              </Pressable>
            ) : null}
            <TextInput
              accessibilityLabel="Message"
              editable={!isBusy && !isListening}
              multiline={!secretTyping}
              secureTextEntry={secretTyping}
              onChangeText={setDraft}
              onContentSizeChange={(e) => setInputHeight(Math.min(COMPOSER_MAX, Math.max(40, Math.ceil(e.nativeEvent.contentSize.height) + 16)))}
              scrollEnabled={inputHeight >= COMPOSER_MAX}
              onSubmitEditing={sendCurrentInput}
              placeholder={
                isListening
                  ? `Listening… ${recordingSeconds}s`
                  : "Message Diablo"
              }
              placeholderTextColor={LOOK.muted}
              returnKeyType="send"
              style={[styles.composerInput, { height: inputHeight }]}
              value={draft}
            />
            <Pressable android_disableSound
              accessibilityRole="button"
              accessibilityLabel={isListening ? "Stop recording" : "Start recording"}
              onPress={toggleListening}
              style={[styles.roundChip, isListening && { backgroundColor: LOOK.accent }]}
            >
              <MaterialIcons name={isListening ? "stop" : "mic"} size={22} color={isListening ? "#FFFFFF" : LOOK.ink} />
            </Pressable>
            {isBusy && !isListening ? (
              <Pressable android_disableSound
                accessibilityRole="button"
                accessibilityLabel="Stop"
                onPress={() => { jobStop.current = true; stopNow.current?.(); }}
                style={[styles.roundChip, { backgroundColor: LOOK.accent }]}
              >
                <MaterialIcons name="stop" size={22} color="#FFFFFF" />
              </Pressable>
            ) : null}
            <Pressable android_disableSound
              accessibilityRole="button"
              tick
              accessibilityLabel="Send message"
              disabled={!canSend}
              onPress={sendCurrentInput}
              style={[styles.roundChip, { backgroundColor: LOOK.ink, opacity: canSend ? 1 : 0.28 }]}
            >
              <MaterialIcons name="arrow-upward" size={22} color="#FFFFFF" />
            </Pressable>
          </View>

          {!kbOpen && !draft && !isBusy && !isListening && !pending && attachments.length === 0 && !docChat ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={[styles.quickScroll, { marginBottom: Math.max(insets.bottom, 8) }]} contentContainerStyle={styles.quickRow}>
              {([
                { label: "Search", icon: "search", run: () => setSearchOpen(true) },
                { label: "Notes", icon: "edit-note", run: () => setNotesOpen(true) },
                { label: "Alarm", icon: "alarm", run: () => setAlarmsOpen(true) },
                { label: "Files", icon: "folder-open", run: () => setFilesOpen(true) },
                ...(hasLink() ? [{ label: chat.paired ? "My phone" : "Add phone", icon: "smartphone" as const, run: () => openPhone(chat.paired ? "phone" : "add") }] : []),
              ] as const).map((q) => (
                <Pressable android_disableSound key={q.label} accessibilityRole="button" onPress={q.run} style={styles.quickChip}>
                  <MaterialIcons name={q.icon} size={15} color={LOOK.accent} />
                  <Text style={styles.quickText}>{q.label}</Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
        </View>

        {menuOpen ? (
          <View style={StyleSheet.absoluteFill}>
            <Pressable android_disableSound
              accessibilityRole="button"
              accessibilityLabel="Close menu"
              onPress={() => setMenuOpen(false)}
              style={styles.menuBackdrop}
            />
            <View style={styles.menuPanel}>
              <View style={{ alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 24 }}>
                <Text style={{ color: LOOK.ink, fontFamily: LOOK.serif, fontSize: 30 }}>Diablo AI</Text>
                <Pressable android_disableSound
                  accessibilityRole="button"
                  accessibilityLabel="Close menu"
                  hitSlop={8}
                  onPress={() => setMenuOpen(false)}
                  style={styles.headerIcon}
                >
                  <MaterialIcons name="close" size={24} color={LOOK.ink} />
                </Pressable>
              </View>

              <ScrollView testID="menu-scroll" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 24 }}>
              <View style={styles.tileGrid}>
                {TILE_MENU.map((id) => {
                  const item = menuItems.find((i) => i.id === id)!;
                  return (
                    <Pressable android_disableSound
                      key={id}
                      accessibilityRole="button"
                      accessibilityLabel={item.label}
                      onPress={() => selectMenuItem(id)}
                      style={styles.tile}
                    >
                      <MenuIcon id={id} icon={item.icon} size={44} />
                      <Text style={styles.tileLabel}>{item.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {MENU_GROUPS.map((g) => (
                <View key={g.title}>
                  <Text style={styles.menuGroup}>{g.title}</Text>
                  {g.ids.map((id) => renderMenuItem(menuItems.find((i) => i.id === id)!))}
                </View>
              ))}
              </ScrollView>
            </View>
          </View>
        ) : null}

        {sizeOpen ? <TextSizeSheet onClose={() => finishChild(() => setSizeOpen(false))} /> : null}
        {effortOpen ? <EffortSheet value={settings.effort} onPick={(id) => updateSettings({ ...settings, effort: id })} onClose={() => finishChild(() => setEffortOpen(false))} /> : null}

        {providersOpen ? (
          <ProvidersPanel
            settings={settings}
            onSettingsChange={updateSettings}
            onKeysChanged={() => void configuredProviders().then(setConfigured)}
            onClose={() => setProvidersOpen(false)}
          />
        ) : null}

        {skillsOpen ? (
          <SkillsPanel
            settings={settings}
            onSettingsChange={updateSettings}
            onClose={() => setSkillsOpen(false)}
          />
        ) : null}

        {googleOpen ? <GooglePanel onClose={() => finishChild(() => setGoogleOpen(false))} /> : null}
        {builderOpen ? <BuilderPanel onClose={() => setBuilderOpen(false)} /> : null}
        <BrowserPanel
          onAsk={(text) => void runTurn(text, "text")}
          stepCap={settings.browserStepCap}
          onStepCap={(n) => updateSettings({ ...settings, browserStepCap: n })}
          voice={{
            state: voiceState,
            busy: isBusy,
            live: livePartial,
            seconds: recordingSeconds,
            onMic: () => {
              if (voiceState === "speaking") stopSpeaking();
              else toggleListening();
            },
            review: pending ? (
              <TranscriptReview
                transcript={pending.text}
                onChange={(text) => setPending({ text })}
                onSend={() => void submitPending()}
                onDiscard={discardPending}
                secondsLeft={countdown}
                onEditStart={() => setCountdown(null)}
              />
            ) : null,
            reply: [...messages].reverse().find((m) => m.role === "assistant" && (m.kind === "text" || m.kind === "error"))?.text ?? "",
            error: voiceError ? `${voiceError.title}. ${voiceError.detail}` : null,
            onDismissError: dismissVoiceError,
          }}
        />
        {activityOpen ? <ActivityPanel onClose={() => setActivityOpen(false)} /> : null}
        {meterOpen ? <DataMeterPanel onClose={() => setMeterOpen(false)} /> : null}
        {devicesOpen ? <DevicesPanel onClose={() => setDevicesOpen(false)} onConnect={() => { setDevicesOpen(false); openPhone("phone"); }} /> : null}
        {securityOpen ? <SecurityPanel onClose={() => setSecurityOpen(false)} /> : null}
        {modeSheetOpen ? <AskModeSheet value={askMode} onPick={(m) => { setAskMode(m); setModeSheetOpen(false); }} onClose={() => setModeSheetOpen(false)} /> : null}
        {actionMsg ? <MessageActionsSheet text={actionMsg.text} pinned={pinnedIds.has(actionMsg.id)} onPick={(a) => void runMessageAction(a)} onClose={() => setActionMsg(null)} /> : null}
        {openedDoc ? <DocViewer path={openedDoc.path} name={openedDoc.name} onClose={() => setOpenedDoc(null)} /> : null}
        {openedView ? <FileViewer items={openedView} index={0} onClose={() => setOpenedView(null)} /> : null}
        {openedLine ? <View pointerEvents="none" style={styles.openedPill}><Text style={styles.openedPillText}>{openedLine}</Text></View> : null}
        {cardView?.kind === "media" ? <FileViewer items={cardView.items ?? []} index={0} onClose={() => setCardView(null)} onShare={(p) => void openItem(p, true)} onOpenOther={(p) => void openItem(p, false)} onDelete={(p) => deleteCardFile(p)} /> : null}
        {cardView?.kind === "doc" ? <DocViewer path={cardView.path} name={cardView.name} onClose={() => setCardView(null)} onShare={() => void openItem(cardView.path, true)} onOther={() => void openItem(cardView.path, false)} onDelete={() => deleteCardFile(cardView.path)} /> : null}
        {pickOpen ? (
          <UniversalSearch
            filesOnly
            onClose={() => setPickOpen(false)}
            onPick={(h) => {
              setPickOpen(false);
              if (pickMode === "doc") return void startDocChat(h.path, h.name);
              if (attachments.length >= 4) return appAlert("Four files at most", "Remove one first.");
              void addAttachment(() => attachFromPhone(h.path, h.name, h.size));
            }}
          />
        ) : null}
        {chatsOpen ? (
          <ChatsPanel
            current={messagesRef.current}
            busy={isBusy}
            onSwitch={(list) => { setMessages(list); setDocChat(null); }}
            onRead={(t) => {
              const chunks = chunkForSpeechFast(t);
              if (!chunks.length) return;
              voiceNow.current = voiceSettings(settingsRef.current.personaStyle, settingsRef.current.deeperVoice);
              pauseReaderForReply();
              getSpeechQueue().play(chunks);
            }}
            onClose={() => setChatsOpen(false)}
          />
        ) : null}
        {infoPage === "whatsnew" ? <InfoPanel eyebrow="UPDATED" title="What's new" sections={releaseSections(newReleases.length ? newReleases : RELEASES.slice(0, 4))} onClose={() => { setInfoPage(null); setNewReleases([]); }} /> : null}
        {infoPage === "guide" ? <InfoPanel eyebrow="FOR TESTERS" title="Tester guide" sections={[...TESTER_GUIDE]} onClose={() => setInfoPage(null)} /> : null}
        {searchOpen ? <UniversalSearch onClose={() => setSearchOpen(false)} onOpenNotes={() => goTo(() => setSearchOpen(false), () => setNotesOpen(true), () => setSearchOpen(true))} onOpenTasks={() => goTo(() => setSearchOpen(false), () => setInboxOpen(true), () => setSearchOpen(true))} /> : null}
        {scoutOpen ? <ScoutPanel settings={settings} onClose={() => finishChild(() => setScoutOpen(false))} /> : null}
        {notesOpen ? <NotesPanel onClose={() => finishChild(() => setNotesOpen(false))} onOpenPhoneNotes={() => goTo(() => setNotesOpen(false), () => setDevNotesOpen(true), () => setNotesOpen(true))} onOpenInbox={() => goTo(() => setNotesOpen(false), () => setInboxOpen(true), () => setNotesOpen(true))} /> : null}
        {filesOpen ? <FilesPanel onClose={() => setFilesOpen(false)} onSend={(files) => { linkKeep.current = true; setLinkPending({ text: "", subject: "", files }); setLinkOpen(true); }} /> : null}
        {linkOpen && linkPending && !linkFull && hasLink() && getLinkConfig().peers.length > 0 ? <QuickSend pending={linkPending} onDone={() => { if (!linkKeep.current) void cleanSharedFiles(linkPending.files); setLinkPending(null); setLinkOpen(false); chat.reload(); }} onOpenPanel={() => { if (!linkKeep.current) void cleanSharedFiles(linkPending.files); setLinkPending(null); setLinkStart(undefined); setLinkFull(true); }} /> : linkOpen ? <LinkPanel start={linkStart} pending={linkPending} onPendingDone={() => { if (linkPending && !linkKeep.current) void cleanSharedFiles(linkPending.files); setLinkPending(null); }} onClose={() => { if (linkPending && !linkKeep.current) void cleanSharedFiles(linkPending.files); linkKeep.current = false; setLinkPending(null); setLinkStart(undefined); chat.reload(); finishChild(() => { setLinkOpen(false); setLinkFull(false); }); }} /> : null}
        {peopleOpen ? <PeoplePanel settings={settings} onSettingsChange={updateSettings} onClose={() => setPeopleOpen(false)} onAsk={(text) => { setPeopleOpen(false); void runTurn(text, "text"); }} /> : null}
        <Sheet visible={displayOpen} title="Display" onClose={() => setDisplayOpen(false)}>
          <SheetGroup>
            <SheetRow icon="text-fields" label="Text size" onPress={() => goTo(() => setDisplayOpen(false), () => setSizeOpen(true), () => setDisplayOpen(true))} />
            <SheetRow icon="speed" label="Effort" hint="How hard Diablo thinks before answering" onPress={() => goTo(() => setDisplayOpen(false), () => setEffortOpen(true), () => setDisplayOpen(true))} />
            <SheetRow icon="lightbulb-outline" label="Offers in chat" hint={chat.offersOn ? "On: short cards about your other phone, new files and tips" : "Off: no cards or tips in the chat"} right={<Text style={{ color: LOOK.accent, fontWeight: "600" }}>{chat.offersOn ? "On" : "Off"}</Text>} onPress={() => { void kv.setItem(OFFERS_KEY, chat.offersOn ? "off" : "on").then(chat.reload); }} />
          </SheetGroup>
        </Sheet>
        {videosOpen ? <SavedVideosPanel onSwitch={() => { returnTo.current = null; setVideosOpen(false); setDevNotesOpen(true); }} onClose={() => setVideosOpen(false)} onAsk={(text) => { setVideosOpen(false); void runTurn(text, "text"); }} /> : null}
        {devNotesOpen ? <DeviceNotesPanel onSwitch={() => { returnTo.current = null; setDevNotesOpen(false); setVideosOpen(true); }} onClose={() => finishChild(() => setDevNotesOpen(false))} onOpenNotes={() => goTo(() => setDevNotesOpen(false), () => setNotesOpen(true), () => setDevNotesOpen(true))} onOpenInbox={() => goTo(() => setDevNotesOpen(false), () => setInboxOpen(true), () => setDevNotesOpen(true))} /> : null}
        {inboxOpen ? <InboxPanel onClose={() => finishChild(() => setInboxOpen(false))} /> : null}
        {pdfMakerOpen ? <PdfMakerPanel initial={pdfMakerInitial} onClose={() => { setPdfMakerOpen(false); setPdfMakerInitial(undefined); }} /> : null}
        {attachSheetOpen ? <AttachSheet onChoose={chooseAttach} onClose={() => setAttachSheetOpen(false)} onQuick={() => { setAttachSheetOpen(false); setQuickOpen(true); }} /> : null}
        <Sheet visible={quickOpen} title="Quick actions" onClose={() => setQuickOpen(false)}>
          <SheetGroup>
            {hasLink() ? <SheetRow icon="smartphone" label={chat.paired ? "Send to my other phone" : "Add your other phone"} onPress={() => quick(() => openPhone(chat.paired ? "phone" : "add"))} /> : null}
            {hasLink() && chat.paired ? <SheetRow icon="mic" label="Voice message to my phone" onPress={() => quick(() => openPhone("voice"))} /> : null}
            {hasLink() && chat.paired ? <SheetRow icon="notifications-active" label="Ring my other phone" onPress={() => quick(() => openPhone("ring"))} /> : null}
            <SheetRow icon="check-circle-outline" label="Add a task" hint="Type it in the message box" onPress={() => quick(() => setDraft("Add a task: "))} />
            <SheetRow icon="alarm" label="Set an alarm" onPress={() => quick(() => setAlarmsOpen(true))} />
            {hasLink() ? <SheetRow icon="qr-code-scanner" label="Scan a QR code to connect" onPress={() => quick(() => openPhone("add"))} /> : null}
            <SheetRow icon="folder-open" label="Find files" onPress={() => quick(() => setFilesOpen(true))} />
          </SheetGroup>
        </Sheet>
        {appLocked ? <LockScreen onOpen={() => setAppLocked(false)} /> : null}
        {sharePayload ? (
          !shareMore && hasLink() && picksDeviceFirst(sharePayload, getLinkConfig().peers.length + getLinkConfig().pcs.length)
            ? <QuickSend key={sharePayload.files[0]?.path} pending={sharePayload} onDone={() => closeShare()} onMore={() => setShareMore(true)} onOpenPanel={() => { closeShare(); linkKeep.current = false; setLinkPending(null); setLinkStart(undefined); setLinkFull(true); setLinkOpen(true); }} />
            : <SharePanel payload={sharePayload} canSendToPhone={hasLink()} onChoose={(a) => void chooseShare(a)} onClose={() => closeShare()} />
        ) : null}

        {alarmsOpen ? (
          <AlarmsPanel
            onClose={() => setAlarmsOpen(false)}
            onTestNow={() => {
              setAlarmsOpen(false);
              setRinging({ id: "test-alarm", hour: new Date().getHours(), minute: new Date().getMinutes(), repeat: "none", label: "Test alarm", enabled: true, createdAt: new Date().toISOString(), notificationIds: [] });
            }}
          />
        ) : null}

        {ringing ? (
          <AlarmScreen
            alarm={ringing}
            settings={settings}
            onDismiss={() => void endAlarm(ringing)}
            onSnooze={(m) => void endAlarm(ringing, m)}
          />
        ) : null}

        {voicePanelOpen ? (
          <VoicePanel
            directMode={configured.length > 0}
            directLabel={sttLabel}
            settings={settings}
            onChange={updateSettings}
            onClose={() => setVoicePanelOpen(false)}
          />
        ) : null}

        {dataPanelOpen ? (
          <DataPanel
            onOpenProactive={() => goTo(() => setDataPanelOpen(false), () => setScoutOpen(true), () => setDataPanelOpen(true))}
            onOpenGoogle={() => goTo(() => setDataPanelOpen(false), () => setGoogleOpen(true), () => setDataPanelOpen(true))}
            onOpenPhone={() => goTo(() => setDataPanelOpen(false), () => setLinkOpen(true), () => setDataPanelOpen(true))}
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
  openedPill: { alignSelf: "center", backgroundColor: LOOK.ink, borderRadius: 999, bottom: 96, paddingHorizontal: 12, paddingVertical: 8, position: "absolute" },
  openedPillText: { color: "#FFFFFF", fontSize: 14 },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 6, minHeight: 48 },
  headerIcon: { alignItems: "center", borderRadius: 999, height: 40, justifyContent: "center", width: 40 },
  headerTitle: { color: LOOK.ink, fontFamily: LOOK.serif, fontSize: 21 },
  headerStatus: { color: LOOK.muted, fontSize: 12, marginTop: 1 },
  composer: {
    backgroundColor: LOOK.card,
    borderColor: LOOK.line,
    borderRadius: 28,
    borderWidth: 1,
    alignItems: "flex-end",
    elevation: 1,
    flexDirection: "row",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 6,
    shadowColor: "#000",
    shadowOpacity: 0.03,
    shadowRadius: 4,
  },
  composerInput: { color: LOOK.ink, flex: 1, fontSize: 16, maxHeight: 180, minHeight: 40, paddingHorizontal: 4, paddingVertical: 8, textAlignVertical: "center" },
  liveBox: { paddingHorizontal: 10, paddingBottom: 10 },
  liveText: { color: LOOK.ink, fontSize: 18, fontStyle: "italic", lineHeight: 26 },
  modeChip: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, flexDirection: "row", gap: 4, minHeight: 36, paddingHorizontal: 12 },
  modeText: { color: LOOK.soft, fontSize: 13 },
  docBanner: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 16, flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 40, paddingHorizontal: 12 },
  docText: { color: LOOK.ink, flex: 1, fontSize: 14 },
  quickScroll: { flexGrow: 0, marginBottom: 6 },
  quickRow: { alignItems: "center", flexDirection: "row", gap: 8 },
  example: { alignItems: "center", backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 16, borderWidth: 1, flexDirection: "row", gap: 8, minHeight: 44, paddingHorizontal: 12 },
  exampleText: { color: LOOK.ink, flex: 1, fontSize: 14 },
  quickChip: { alignItems: "center", backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 4, minHeight: 32, paddingHorizontal: 12 },
  quickText: { color: LOOK.soft, fontSize: 13 },
  composerRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginTop: 4 },
  roundChip: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  onboardingButton: {
    alignItems: "center",
    backgroundColor: LOOK.accent,
    borderRadius: 999,
    paddingHorizontal: 24,
    paddingVertical: 16,
  },
  menuBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(31, 29, 27, 0.32)",
  },
  menuPanel: {
    backgroundColor: LOOK.drawer,
    elevation: 12,
    height: "100%",
    paddingHorizontal: 16,
    paddingTop: 28,
    shadowColor: "#000",
    shadowOpacity: 0.14,
    shadowRadius: 18,
    width: "84%",
  },
  menuItem: {
    alignItems: "center",
    borderRadius: 16,
    flexDirection: "row",
    gap: 12,
    marginBottom: 2,
    minHeight: 54,
    paddingHorizontal: 12,
  },
  menuItemSelected: {
    backgroundColor: "#E9E7E1",
  },
  menuLabel: { color: LOOK.ink, flex: 1, fontSize: 18 },
  menuGroup: { color: LOOK.muted, fontSize: 13, letterSpacing: 1, marginBottom: 4, marginTop: 20, paddingHorizontal: 12, textTransform: "uppercase" },
  tileGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: { ...LIFT, alignItems: "center", backgroundColor: LOOK.card, borderRadius: 16, gap: 8, justifyContent: "center", minHeight: 88, width: "48%", flexGrow: 1 },
  tileLabel: { color: LOOK.ink, fontSize: 16 },
});
