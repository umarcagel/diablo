import { MaterialIcons } from "@expo/vector-icons";
import { appAlert } from "@/lib/app-alert";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { BackHandler, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { browser, type Tab } from "@/lib/browser/controller";
import { nativeBrowser, nativeWebView } from "@/lib/browser/native";
import { HOME_URL, MAX_TABS, hostOf, normalizeTarget } from "@/shared/browser";
import { MAX_STEP_CAP, MIN_STEP_CAP } from "@/shared/browser-act";
import { formatMoney, formatTable, rankOffers, toCsv } from "@/shared/research";
import { researchStore } from "@/lib/research/store";
import { copyText } from "@/lib/clipboard";
import { Sheet, SheetGroup, SheetRow } from "@/components/sheet";
import { kv } from "@/lib/storage";
import { addNote } from "@/lib/storage/store";
import { createText } from "@/lib/files-api";
import { continueOnOtherPhone } from "@/lib/link-extras";
import { rememberPosition, savedPosition } from "@/lib/position";
import { controlReader, readText, readerStatus } from "@/lib/reader";
import { READER_JS, addSaved, findJs, pageAsNote, pageFileName, parsePageText, parseSaved, worthRemembering, type PageText, type Saved } from "@/shared/browser-read";

const MARKS_KEY = "diablo.web.marks.v1";
const HISTORY_KEY = "diablo.web.history.v1";

export type BrowserVoice = {
  state: "idle" | "listening" | "processing" | "speaking" | "error";
  /** Diablo is busy answering, so the mic cannot start a new recording. */
  busy: boolean;
  /** What the phone has heard so far while listening. */
  live: string;
  seconds: number;
  /** Start or stop listening, or stop Diablo speaking. */
  onMic: () => void;
  /** The transcript waiting to be sent (with its Send / Discard controls), when there is one. */
  review: ReactNode;
  /** Diablo's latest reply, shown here because the chat is behind the browser. */
  reply: string;
  error: string | null;
  onDismissError: () => void;
};

type Props = {
  /** Sends a request to the chat, e.g. "Read this page and tell me what matters." */
  onAsk: (text: string) => void;
  voice: BrowserVoice;
  /** The most actions Diablo may take in one task. */
  stepCap: number;
  onStepCap: (n: number) => void;
};

const RED = "#A31621";
const INK = "#1F1D1B";

/** Diablo's browser: tabs, address bar and the page. Rendered whenever a tab exists; kept laid out (but off screen) when hidden so Diablo can still read it. */
export function BrowserPanel({ onAsk, voice, stepCap, onStepCap }: Props) {
  const state = useSyncExternalStore(browser.subscribe, browser.get, browser.get);
  const insets = useSafeAreaInsets();
  const [address, setAddress] = useState("");
  const [editing, setEditing] = useState(false);
  const [tabsOpen, setTabsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [note, setNote] = useState("");
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const WebView = nativeWebView();
  const [dismissedReply, setDismissedReply] = useState(voice.reply);
  const [resultsOpen, setResultsOpen] = useState(false);
  const offers = useSyncExternalStore(researchStore.subscribe, researchStore.get);
  // Bars slide away while reading; scrolling up (or reaching the top) brings them back.
  const [bars, setBars] = useState(true);
  const barsLock = useRef(0);
  const posTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restored = useRef("");
  const [replyOpen, setReplyOpen] = useState(false);
  const [readerOpen, setReaderOpen] = useState(false);
  const [page, setPage] = useState<PageText | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState("");
  const [list, setList] = useState<null | "marks" | "history">(null);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [reading, setReading] = useState(readerStatus().state);
  useEffect(() => {
    if (!state.visible) return;
    const t = setInterval(() => setReading(readerStatus().state), 1500);
    return () => clearInterval(t);
  }, [state.visible]);
  useEffect(() => () => void (posTimer.current && clearTimeout(posTimer.current)), []);

  const active = state.tabs.find((t) => t.id === state.activeId) ?? null;
  useEffect(() => {
    if (!editing) setAddress(active?.url ?? "");
  }, [active?.url, editing]);
  useEffect(() => () => void (noteTimer.current && clearTimeout(noteTimer.current)), []);
  // The phone's Back button goes back a page first, then closes the browser.
  useEffect(() => {
    if (!state.visible) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (readerOpen || list || findOpen || replyOpen) {
        setReaderOpen(false);
        setList(null);
        setFindOpen(false);
        setReplyOpen(false);
        return true;
      }
      const cur = browser.get();
      const tab = cur.tabs.find((t) => t.id === cur.activeId);
      if (tab?.canGoBack) browser.sendCommand(tab.id, "back");
      else browser.hide();
      return true;
    });
    return () => sub.remove();
  }, [state.visible, readerOpen, list, findOpen, replyOpen]);

  // Notices from Diablo (sign-in or human check needed, blocked actions) appear on the page.
  const noticeN = state.notice?.n ?? 0;
  useEffect(() => {
    if (state.notice) say(state.notice.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeN]);

  const say = (text: string) => {
    setNote(text);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(""), 4000);
  };

  const makeReport = async (format: "pdf" | "xlsx") => {
    say("Making the report…");
    try {
      const { runReportTool } = await import("@/lib/device-tools-report");
      const made = await runReportTool("report_create", { title: "Price comparison", format, source: "results" }, async () => true); // the user just tapped the button
      if (!made.ok) return say(made.error ?? "The report could not be made.");
      const shared = await runReportTool("report_open", { action: "share", format }, async () => true);
      say(shared.ok ? "Saved in Downloads, Diablo Reports" : `Saved in Downloads, Diablo Reports. ${shared.error ?? ""}`.trim());
    } catch {
      say("The report could not be made.");
    }
  };

  const pick = (fn: () => void) => {
    setMenuOpen(false);
    fn();
  };

  const onScroll = (tab: Tab, y: number, dy: number) => {
    if (Date.now() > barsLock.current) {
      if (dy > 10 && bars) {
        barsLock.current = Date.now() + 500;
        setBars(false);
      } else if ((dy < -10 || y < 5) && !bars) {
        barsLock.current = Date.now() + 500;
        setBars(true);
      }
    }
    if (posTimer.current) clearTimeout(posTimer.current);
    posTimer.current = setTimeout(async () => {
      const v = await browser.evaluate(tab.id, "window.scrollY", 3000);
      const n = Number(v);
      if (Number.isFinite(n)) rememberPosition(`web:${tab.url}`, n);
    }, 700);
  };

  const onPageLoaded = async (tab: Tab, url: string) => {
    if (!worthRemembering(url)) return;
    const hist = parseSaved(await kv.getItem(HISTORY_KEY).catch(() => null));
    void kv.setItem(HISTORY_KEY, JSON.stringify(addSaved(hist, { url, title: tab.title, at: Date.now() }, 100))).catch(() => undefined);
    if (restored.current === `${tab.id}|${url}`) return;
    restored.current = `${tab.id}|${url}`;
    const y = await savedPosition(`web:${url}`);
    if (y > 120) setTimeout(() => void browser.evaluate(tab.id, `window.scrollTo(0,${Math.round(y)});1`, 3000), 700);
  };

  const readPage = async (): Promise<PageText | null> => {
    if (!active) return null;
    const p = parsePageText(await browser.evaluate(active.id, READER_JS, 10000));
    if (!p) say("There is no readable text on this page.");
    return p;
  };
  const readAloud = async () => {
    const p = await readPage();
    if (!p) return;
    const r = readText(p.text, p.title || hostOf(p.url));
    say(r.ok ? "Reading aloud. Controls are at the bottom." : r.error);
    setReading(readerStatus().state);
  };
  const openReader = async () => {
    const p = await readPage();
    if (!p) return;
    setPage(p);
    setReaderOpen(true);
  };
  const toNote = async () => {
    if (!page) return;
    await addNote(kv, pageAsNote(page), page.title || hostOf(page.url));
    say("Saved in Notes");
  };
  const toFile = () => {
    if (!page) return;
    const r = createText("Download", pageFileName(page), pageAsNote(page));
    say(r.ok ? "Saved in Downloads" : r.error ?? "Could not save the file");
  };
  const showList = async (kind: "marks" | "history") => {
    setSaved(parseSaved(await kv.getItem(kind === "marks" ? MARKS_KEY : HISTORY_KEY).catch(() => null)));
    setList(kind);
  };
  const addMark = async () => {
    if (!active) return;
    const l = parseSaved(await kv.getItem(MARKS_KEY).catch(() => null));
    await kv.setItem(MARKS_KEY, JSON.stringify(addSaved(l, { url: active.url, title: active.title, at: Date.now() }, 200))).catch(() => undefined);
    say("Bookmarked");
  };
  const find = (back: boolean) => {
    if (active && findText) void browser.evaluate(active.id, findJs(findText, back), 3000);
  };

  if (state.tabs.length === 0) return null;
  const shown = state.visible;

  const go = () => {
    setEditing(false);
    const ok = browser.open(address, {});
    if (!ok) say("That address can't be opened here.");
  };

  const askDownload = (tab: Tab, e: { url: string; userAgent: string; contentDisposition: string; mimeType: string }) => {
    appAlert("Download this file?", `${hostOf(e.url)}\n\nIt will be saved in your Downloads folder.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Download",
        onPress: () => {
          const name = nativeBrowser()?.download(e.url, e.userAgent, e.contentDisposition, e.mimeType);
          say(name ? `Downloading ${name}. Progress shows in your notifications; if it stops, tap Retry there.` : "This build can't download files yet.");
        },
      },
    ]);
    void tab;
  };

  const clearData = () =>
    appAlert("Clear browsing data?", "This signs you out of every website and removes cookies, saved site data and the cache. Open tabs stay open.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Clear",
        style: "destructive",
        onPress: () => {
          const ok = nativeBrowser()?.clearBrowsingData();
          say(ok ? "Browsing data cleared." : "This build can't clear it yet.");
        },
      },
    ]);

  return (
    <View
      pointerEvents={shown ? "auto" : "none"}
      style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }, !shown && styles.hidden]}
    >
      {bars || editing || findOpen ? (
      <View style={styles.topBar}>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close browser" hitSlop={8} onPress={() => browser.hide()} style={styles.iconBtn}>
          <MaterialIcons name="close" size={22} color={INK} />
        </Pressable>
        <View style={styles.addressBox}>
          <TextInput
            accessibilityLabel="Address or search"
            value={editing ? address : active ? hostOf(active.url) : ""}
            onFocus={() => {
              setEditing(true);
              setAddress(active?.url ?? "");
            }}
            onChangeText={setAddress}
            onSubmitEditing={go}
            onBlur={() => setEditing(false)}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="go"
            selectTextOnFocus
            placeholder="Search or type an address"
            placeholderTextColor="#85817B"
            style={styles.addressInput}
          />
        </View>
        <Pressable
          android_disableSound
          accessibilityRole="button"
          accessibilityLabel={active?.loading ? "Stop loading" : "Reload"}
          hitSlop={8}
          onPress={() => active && browser.sendCommand(active.id, active.loading ? "stop" : "reload")}
          style={styles.iconBtn}
        >
          <MaterialIcons name={active?.loading ? "close" : "refresh"} size={22} color={INK} />
        </Pressable>
      </View>
      ) : null}
      {findOpen ? (
        <View style={styles.findRow}>
          <TextInput autoFocus value={findText} onChangeText={setFindText} onSubmitEditing={() => find(false)} placeholder="Find in page" placeholderTextColor="#85817B" returnKeyType="search" style={styles.findInput} />
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Previous match" onPress={() => find(true)} style={styles.iconBtn}><MaterialIcons name="keyboard-arrow-up" size={24} color={INK} /></Pressable>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Next match" onPress={() => find(false)} style={styles.iconBtn}><MaterialIcons name="keyboard-arrow-down" size={24} color={INK} /></Pressable>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close find" onPress={() => setFindOpen(false)} style={styles.iconBtn}><MaterialIcons name="close" size={22} color={INK} /></Pressable>
        </View>
      ) : null}
      {bars ? <View style={[styles.progress, { opacity: active?.loading ? 1 : 0 }]} /> : null}

      <View style={{ flex: 1 }}>
        {WebView ? (
          state.tabs.map((tab) => {
            const isActive = tab.id === state.activeId;
            return (
              <View key={tab.id} pointerEvents={isActive ? "auto" : "none"} style={[StyleSheet.absoluteFill, !isActive && styles.offscreen]}>
                <WebView
                  style={{ flex: 1 }}
                  url={tab.target}
                  active={isActive}
                  desktop={Boolean(tab.desktop)}
                  command={state.command?.tabId === tab.id ? state.command.json : undefined}
                  onLoadStart={(e) => browser.update(tab.id, { loading: true, url: e.nativeEvent.url || tab.url })}
                  onLoadEnd={(e) => {
                    browser.update(tab.id, { loading: false, url: e.nativeEvent.url || tab.url, title: e.nativeEvent.title || hostOf(e.nativeEvent.url || tab.url), canGoBack: e.nativeEvent.canGoBack, canGoForward: e.nativeEvent.canGoForward });
                    if (isActive) void onPageLoaded({ ...tab, title: e.nativeEvent.title || tab.title }, e.nativeEvent.url || tab.url);
                  }}
                  onScroll={(e) => isActive && onScroll(tab, e.nativeEvent.y, e.nativeEvent.dy)}
                  onTitle={(e) => browser.update(tab.id, { title: e.nativeEvent.title || tab.title })}
                  onNewWindow={(e) => {
                    if (!browser.open(e.nativeEvent.url, { newTab: true })) say("That link can't be opened here.");
                  }}
                  onDownload={(e) => askDownload(tab, e.nativeEvent)}
                  onResult={(e) => browser.deliver(e.nativeEvent.id, e.nativeEvent.value)}
                  onBlocked={(e) => say(e.nativeEvent.url === "popup" ? "A pop-up was blocked." : "A page tried to open another app. Blocked.")}
                />
              </View>
            );
          })
        ) : (
          <View style={styles.missing}>
            <Text style={styles.missingText}>
              {Platform.OS === "android" ? "This version of Diablo AI was built without the browser view. Please install the newest version." : "The browser works in the Android app only."}
            </Text>
          </View>
        )}
        <View pointerEvents="box-none" style={styles.voiceLayer}>
          {voice.error ? (
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Dismiss" onPress={voice.onDismissError} style={styles.strip}>
              <Text style={styles.stripText} numberOfLines={1}>{voice.error}</Text>
            </Pressable>
          ) : null}
          {voice.review}
          {voice.state === "listening" ? (
            <View style={styles.strip}>
              <Text style={[styles.stripText, !voice.live && { color: "#85817B" }]} numberOfLines={1}>{voice.live || `Listening… ${voice.seconds}s`}</Text>
            </View>
          ) : null}
          <View style={styles.micRow} pointerEvents="box-none">
            <View style={{ flexDirection: "row", gap: 8 }} pointerEvents="box-none">
              {state.task ? (
                <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Stop the task" disabled={state.task.stopped} onPress={() => browser.stopTask()} style={[styles.stopPill, state.task.stopped && { opacity: 0.6 }]}>
                  <MaterialIcons name="stop" size={18} color="#FFFFFF" />
                  <Text style={styles.stopText}>{state.task.stopped ? "Stopping…" : `Stop · ${state.task.used}/${state.task.cap}`}</Text>
                </Pressable>
              ) : null}
              {reading !== "idle" ? (
                <View style={styles.readPill}>
                  <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Previous paragraph" hitSlop={6} onPress={() => controlReader("back")}><MaterialIcons name="skip-previous" size={22} color={INK} /></Pressable>
                  <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={reading === "playing" ? "Pause reading" : "Continue reading"} hitSlop={6} onPress={() => { controlReader(reading === "playing" ? "pause" : "resume"); setReading(readerStatus().state); }}><MaterialIcons name={reading === "playing" ? "pause" : "play-arrow"} size={24} color={INK} /></Pressable>
                  <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Next paragraph" hitSlop={6} onPress={() => controlReader("forward")}><MaterialIcons name="skip-next" size={22} color={INK} /></Pressable>
                  <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Slower" hitSlop={6} onPress={() => controlReader("slower")}><MaterialIcons name="remove" size={18} color={INK} /></Pressable>
                  <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Faster" hitSlop={6} onPress={() => controlReader("faster")}><MaterialIcons name="add" size={18} color={INK} /></Pressable>
                  <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Stop reading" hitSlop={6} onPress={() => { controlReader("stop"); setReading("idle"); }}><MaterialIcons name="close" size={20} color={RED} /></Pressable>
                </View>
              ) : null}
            </View>
            <View style={{ flexDirection: "row", gap: 8 }} pointerEvents="box-none">
              {!voice.review && voice.state !== "listening" && voice.reply && voice.reply !== dismissedReply ? (
                <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Show Diablo's reply" onPress={() => setReplyOpen(true)} style={styles.mic}>
                  <MaterialIcons name="chat-bubble-outline" size={20} color={RED} />
                </Pressable>
              ) : null}
              <Pressable
                android_disableSound
                accessibilityRole="button"
                accessibilityLabel={voice.state === "listening" ? "Stop recording" : voice.state === "speaking" ? "Stop Diablo speaking" : "Speak to Diablo"}
                disabled={voice.busy && voice.state !== "speaking"}
                onPress={voice.onMic}
                style={[styles.mic, voice.state === "listening" && { backgroundColor: RED }, voice.state === "speaking" && { backgroundColor: INK }, voice.busy && voice.state !== "speaking" && { opacity: 0.5 }]}
              >
                <MaterialIcons name={voice.state === "listening" || voice.state === "speaking" ? "stop" : voice.busy ? "hourglass-empty" : "mic"} size={22} color={voice.state === "idle" || voice.state === "error" || (voice.busy && voice.state !== "speaking") ? INK : "#FFFFFF"} />
              </Pressable>
            </View>
          </View>
        </View>
        {note ? (
          <View style={styles.toast}>
            <Text style={styles.toastText}>{note}</Text>
          </View>
        ) : null}
      </View>

      {bars ? (
      <View style={styles.bottomBar}>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back" disabled={!active?.canGoBack} onPress={() => active && browser.sendCommand(active.id, "back")} style={[styles.iconBtn, !active?.canGoBack && { opacity: 0.3 }]}>
          <MaterialIcons name="arrow-back" size={24} color={INK} />
        </Pressable>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Forward" disabled={!active?.canGoForward} onPress={() => active && browser.sendCommand(active.id, "forward")} style={[styles.iconBtn, !active?.canGoForward && { opacity: 0.3 }]}>
          <MaterialIcons name="arrow-forward" size={24} color={INK} />
        </Pressable>
        <Pressable
          android_disableSound
          accessibilityRole="button"
          accessibilityLabel="Ask Diablo about this page"
          onPress={() => {
            browser.hide();
            onAsk("Read the page open in the browser and tell me what matters on it.");
          }}
          style={styles.iconBtn}
        >
          <MaterialIcons name="auto-awesome" size={22} color={RED} />
        </Pressable>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Tabs, ${state.tabs.length} open`} onPress={() => setTabsOpen(true)} style={styles.tabsBtn}>
          <Text style={styles.tabsText}>{state.tabs.length}</Text>
        </Pressable>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="More" onPress={() => setMenuOpen(true)} style={styles.iconBtn}>
          <MaterialIcons name="more-vert" size={24} color={INK} />
        </Pressable>
      </View>
      ) : null}

      <Sheet visible={tabsOpen} title="Tabs" onClose={() => setTabsOpen(false)}>
        <SheetGroup>
          {state.tabs.map((t) => (
            <SheetRow
              key={t.id}
              label={t.title || hostOf(t.url)}
              hint={hostOf(t.url)}
              selected={t.id === state.activeId}
              onPress={() => {
                browser.switchTo(t.id);
                setTabsOpen(false);
              }}
              right={
                <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Close ${t.title}`} hitSlop={8} onPress={() => browser.close(t.id)}>
                  <MaterialIcons name="close" size={20} color={INK} />
                </Pressable>
              }
            />
          ))}
        </SheetGroup>
        <SheetGroup>
          <SheetRow
            icon="add"
            label={state.tabs.length >= MAX_TABS ? `Limit of ${MAX_TABS} tabs reached` : "New tab"}
            disabled={state.tabs.length >= MAX_TABS}
            onPress={() => {
              setTabsOpen(false);
              browser.open(HOME_URL, { newTab: true });
            }}
          />
        </SheetGroup>
      </Sheet>

      <Sheet visible={resultsOpen} title="Results" onClose={() => setResultsOpen(false)} maxHeight="80%">
        {offers.length === 0 ? (
          <Text style={styles.sheetNote}>Nothing collected yet. Ask Diablo to compare prices, for example "find the cheapest 5kVA inverter in Nigeria".</Text>
        ) : (
          rankOffers(offers).map((g) => (
            <SheetGroup key={g.currency} title={g.currency === "none" ? "No price found" : g.currency === "unknown" ? "Currency not stated" : `Prices in ${g.currency}`}>
              {g.items.map((r, i) => (
                <SheetRow
                  key={`${r.offer.url}-${i}`}
                  label={r.offer.title}
                  hint={`${r.offer.seller}${r.flags.length ? ` · ${r.flags.join(", ")}` : ""}`}
                  right={<Text style={styles.tabTitle}>{formatMoney(r.offer.price, r.offer.currency)}</Text>}
                  onPress={() => {
                    setResultsOpen(false);
                    browser.open(r.offer.url, { newTab: false });
                  }}
                />
              ))}
            </SheetGroup>
          ))
        )}
        {offers.length ? (
          <>
            <SheetGroup>
              <SheetRow icon="content-copy" label="Copy table" onPress={async () => say((await copyText(formatTable(offers, { limit: 30 }))) ? "Table copied" : "Could not copy")} />
              <SheetRow icon="table-chart" label="Copy as CSV" hint="Paste it into a spreadsheet" onPress={async () => say((await copyText(toCsv(offers))) ? "CSV copied" : "Could not copy")} />
              <SheetRow icon="picture-as-pdf" label="Make PDF report" onPress={() => makeReport("pdf")} />
              <SheetRow icon="grid-on" label="Make Excel file" onPress={() => makeReport("xlsx")} />
            </SheetGroup>
            <SheetGroup>
              <SheetRow icon="delete-outline" label="Clear results" danger onPress={() => researchStore.clear()} />
            </SheetGroup>
          </>
        ) : null}
        <Text style={styles.sheetNote}>Prices were read from each page when Diablo visited it and can change. Different currencies are never converted.</Text>
      </Sheet>

      <Sheet visible={replyOpen} title="Diablo" onClose={() => { setReplyOpen(false); setDismissedReply(voice.reply); }} maxHeight="60%">
        <View style={styles.replyCard}>
          <Text style={styles.cardText} selectable>{voice.reply}</Text>
        </View>
      </Sheet>

      <Modal visible={readerOpen} animationType="slide" onRequestClose={() => setReaderOpen(false)}>
        <View style={[styles.readerRoot, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <View style={styles.topBar}>
            <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close text view" hitSlop={8} onPress={() => setReaderOpen(false)} style={styles.iconBtn}><MaterialIcons name="arrow-back" size={24} color={INK} /></Pressable>
            <Text style={[styles.tabTitle, { flex: 1 }]} numberOfLines={1}>{page?.title || "Page text"}</Text>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            <Text selectable style={styles.readerText}>{page?.text}</Text>
          </ScrollView>
          <View style={styles.readerBar}>
            <Pressable android_disableSound accessibilityRole="button" onPress={() => page && readText(page.text, page.title || hostOf(page.url)) && (setReading("playing"), setReaderOpen(false))} style={styles.readerBtn}><MaterialIcons name="volume-up" size={20} color={RED} /><Text style={styles.newTabText}>Listen</Text></Pressable>
            <Pressable android_disableSound accessibilityRole="button" onPress={async () => page && say((await copyText(page.text)) ? "Copied" : "Could not copy")} style={styles.readerBtn}><MaterialIcons name="content-copy" size={20} color={RED} /><Text style={styles.newTabText}>Copy</Text></Pressable>
            <Pressable android_disableSound accessibilityRole="button" onPress={() => page && void Share.share({ title: page.title, message: pageAsNote(page) })} style={styles.readerBtn}><MaterialIcons name="share" size={20} color={RED} /><Text style={styles.newTabText}>Share</Text></Pressable>
            <Pressable android_disableSound accessibilityRole="button" onPress={() => void toNote()} style={styles.readerBtn}><MaterialIcons name="sticky-note-2" size={20} color={RED} /><Text style={styles.newTabText}>Note</Text></Pressable>
            <Pressable android_disableSound accessibilityRole="button" onPress={toFile} style={styles.readerBtn}><MaterialIcons name="save-alt" size={20} color={RED} /><Text style={styles.newTabText}>File</Text></Pressable>
          </View>
          {note ? <View style={[styles.toast, { top: insets.top + 60 }]}><Text style={styles.toastText}>{note}</Text></View> : null}
        </View>
      </Modal>

      <Sheet visible={list !== null} title={list === "marks" ? "Bookmarks" : "History"} onClose={() => setList(null)} maxHeight="75%">
        {saved.length === 0 ? (
          <Text style={styles.sheetNote}>{list === "marks" ? "No bookmarks yet. Use More, then Bookmark this page." : "Nothing here yet."}</Text>
        ) : (
          <SheetGroup>
            {saved.map((x) => (
              <SheetRow
                key={x.url}
                icon={list === "marks" ? "star-outline" : "history"}
                label={x.title || hostOf(x.url)}
                hint={hostOf(x.url)}
                onPress={() => {
                  setList(null);
                  browser.open(x.url, {});
                }}
              />
            ))}
          </SheetGroup>
        )}
      </Sheet>

      <Sheet visible={menuOpen} onClose={() => setMenuOpen(false)}>
        <SheetGroup title="This page">
          <SheetRow icon="volume-up" label="Read aloud" hint="The phone's own voice, no AI" onPress={() => pick(() => void readAloud())} />
          <SheetRow icon="article" label="Page text" hint="Copy, share, save" onPress={() => pick(() => void openReader())} />
          <SheetRow icon={active?.desktop ? "smartphone" : "desktop-windows"} label={active?.desktop ? "Mobile site" : "Desktop site"} hint="Reloads the page" onPress={() => pick(() => { if (active) browser.update(active.id, { desktop: !active.desktop }); })} />
          <SheetRow icon="search" label="Find in page" onPress={() => pick(() => setFindOpen(true))} />
          <SheetRow icon="star-outline" label="Bookmark" onPress={() => pick(() => void addMark())} />
          <SheetRow icon="phone-android" label="Continue on my other phone" hint="Sends this page there" onPress={() => pick(() => { if (active) void continueOnOtherPhone(active.title, active.url, say); })} />
        </SheetGroup>
        <SheetGroup title="Ask Diablo">
          <SheetRow icon="auto-awesome" label="Summarise" onPress={() => pick(() => { browser.hide(); onAsk("Read the page open in the browser and summarise it briefly."); })} />
          <SheetRow icon="translate" label="Translate to English" onPress={() => pick(() => { browser.hide(); onAsk("Read the page open in the browser and translate its main text into English."); })} />
        </SheetGroup>
        <SheetGroup title="Browse">
          <SheetRow icon="bookmarks" label="Bookmarks" onPress={() => pick(() => void showList("marks"))} />
          <SheetRow icon="history" label="History" onPress={() => pick(() => void showList("history"))} />
          <SheetRow icon="list-alt" label={`Results${offers.length ? ` (${offers.length})` : ""}`} onPress={() => pick(() => setResultsOpen(true))} />
        </SheetGroup>
        <SheetGroup title="Task limit">
          <SheetRow
            icon="speed"
            label={`${stepCap} steps`}
            hint="Most actions Diablo takes before it stops and asks"
            right={
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Fewer steps" disabled={stepCap <= MIN_STEP_CAP} onPress={() => onStepCap(Math.max(MIN_STEP_CAP, stepCap - 10))} style={[styles.capBtn, stepCap <= MIN_STEP_CAP && { opacity: 0.3 }]}>
                  <MaterialIcons name="remove" size={20} color={INK} />
                </Pressable>
                <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="More steps" disabled={stepCap >= MAX_STEP_CAP} onPress={() => onStepCap(Math.min(MAX_STEP_CAP, stepCap + 10))} style={[styles.capBtn, stepCap >= MAX_STEP_CAP && { opacity: 0.3 }]}>
                  <MaterialIcons name="add" size={20} color={INK} />
                </Pressable>
              </View>
            }
          />
        </SheetGroup>
        <SheetGroup title="Tidy up">
          <SheetRow icon="tab-unselected" label="Close all tabs" onPress={() => pick(() => browser.closeAll())} />
          <SheetRow icon="delete-outline" label="Clear browsing data" hint="Signs you out of every site" danger onPress={() => pick(clearData)} />
        </SheetGroup>
        <Text style={styles.sheetNote}>
          Diablo asks before paying, sending, posting or deleting, and never types passwords. You can take over at any time. Some sites, such as Google sign-in, refuse to work inside any app's browser.
        </Text>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: "#FFFFFF", bottom: 0, left: 0, position: "absolute", right: 0, top: 0, zIndex: 40 },
  hidden: { left: -5000, right: 5000 },
  offscreen: { left: -5000, right: 5000 },
  topBar: { alignItems: "center", flexDirection: "row", gap: 8, paddingHorizontal: 8, paddingVertical: 6 },
  iconBtn: { alignItems: "center", height: 40, justifyContent: "center", width: 40 },
  addressBox: { backgroundColor: "#F0EEE9", borderRadius: 999, flex: 1, paddingHorizontal: 14 },
  addressInput: { color: INK, fontSize: 15, paddingVertical: 8 },
  progress: { backgroundColor: RED, height: 2 },
  bottomBar: { alignItems: "center", borderTopColor: "#E7E4DE", borderTopWidth: 1, flexDirection: "row", justifyContent: "space-around", paddingHorizontal: 8, paddingVertical: 4 },
  askBtn: { alignItems: "center", backgroundColor: RED, borderRadius: 999, flex: 1, flexDirection: "row", gap: 8, justifyContent: "center", marginHorizontal: 4, paddingVertical: 10 },
  askText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  tabsBtn: { alignItems: "center", borderColor: INK, borderRadius: 8, borderWidth: 2, height: 26, justifyContent: "center", marginHorizontal: 8, width: 26 },
  tabsText: { color: INK, fontSize: 13, fontWeight: "700" },
  missing: { alignItems: "center", flex: 1, justifyContent: "center", padding: 24 },
  missingText: { color: "#4A4743", fontSize: 15, lineHeight: 22, textAlign: "center" },
  toast: { alignSelf: "center", backgroundColor: "#1F1D1B", borderRadius: 12, top: 12, paddingHorizontal: 14, paddingVertical: 8, position: "absolute" },
  toastText: { color: "#FFFFFF", fontSize: 13 },
  voiceLayer: { bottom: 10, gap: 8, left: 10, position: "absolute", right: 10 },
  strip: { alignSelf: "flex-start", backgroundColor: "#FFFFFF", borderColor: "#E7E4DE", borderRadius: 999, borderWidth: 1, elevation: 4, maxWidth: "100%", paddingHorizontal: 14, paddingVertical: 6 },
  stripText: { color: INK, fontSize: 13 },
  readPill: { alignItems: "center", backgroundColor: "#FFFFFF", borderColor: "#E7E4DE", borderRadius: 999, borderWidth: 1, elevation: 6, flexDirection: "row", gap: 12, height: 44, paddingHorizontal: 14 },
  findRow: { alignItems: "center", flexDirection: "row", paddingHorizontal: 8 },
  findInput: { backgroundColor: "#F0EEE9", borderRadius: 999, color: INK, flex: 1, fontSize: 15, paddingHorizontal: 14, paddingVertical: 8 },
  readerRoot: { backgroundColor: "#FFFFFF", flex: 1 },
  readerText: { color: INK, fontSize: 17, lineHeight: 28 },
  readerBar: { borderTopColor: "#E7E4DE", borderTopWidth: 1, flexDirection: "row", justifyContent: "space-around", paddingVertical: 8 },
  readerBtn: { alignItems: "center", gap: 2, paddingHorizontal: 8 },
  card: { backgroundColor: "#FFFFFF", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, elevation: 4, paddingHorizontal: 14, paddingVertical: 10 },
  cardText: { color: INK, fontSize: 15, lineHeight: 21 },
  micRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  mic: { alignItems: "center", backgroundColor: "#FFFFFF", borderColor: "#E7E4DE", borderRadius: 999, borderWidth: 1, elevation: 6, height: 44, justifyContent: "center", width: 44 },
  stopPill: { alignItems: "center", backgroundColor: RED, borderRadius: 999, elevation: 6, flexDirection: "row", gap: 4, paddingHorizontal: 14, paddingVertical: 10 },
  stopText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  capRow: { alignItems: "center", flexDirection: "row", paddingVertical: 10 },
  capBtn: { alignItems: "center", borderColor: "#E7E4DE", borderRadius: 999, borderWidth: 1, height: 34, justifyContent: "center", width: 34 },
  sheetBackdrop: { backgroundColor: "rgba(0,0,0,0.35)", flex: 1, justifyContent: "flex-end" },
  sheet: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 18 },
  sheetTitle: { color: INK, fontSize: 18, fontWeight: "700", marginBottom: 8 },
  replyCard: { backgroundColor: "#FFFFFF", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, padding: 14 },
  sheetNote: { color: "#4A4743", fontSize: 13, lineHeight: 19, marginTop: 10 },
  tabRow: { alignItems: "center", flexDirection: "row", paddingVertical: 10 },
  tabTitle: { color: INK, fontSize: 16, fontWeight: "600" },
  tabUrl: { color: "#85817B", fontSize: 13 },
  newTab: { alignItems: "center", flexDirection: "row", gap: 8, paddingVertical: 12 },
  newTabText: { color: RED, fontSize: 15, fontWeight: "700" },
});
