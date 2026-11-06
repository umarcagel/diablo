import { MaterialIcons } from "@expo/vector-icons";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, BackHandler, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { browser, type Tab } from "@/lib/browser/controller";
import { nativeBrowser, nativeWebView } from "@/lib/browser/native";
import { HOME_URL, MAX_TABS, hostOf, normalizeTarget } from "@/shared/browser";

type Props = {
  /** Sends a request to the chat, e.g. "Read this page and tell me what matters." */
  onAsk: (text: string) => void;
};

const RED = "#B3202A";
const INK = "#231113";

/** Diablo's browser: tabs, address bar and the page. Rendered whenever a tab exists; kept laid out (but off screen) when hidden so Diablo can still read it. */
export function BrowserPanel({ onAsk }: Props) {
  const state = useSyncExternalStore(browser.subscribe, browser.get, browser.get);
  const insets = useSafeAreaInsets();
  const [address, setAddress] = useState("");
  const [editing, setEditing] = useState(false);
  const [tabsOpen, setTabsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [note, setNote] = useState("");
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const WebView = nativeWebView();

  const active = state.tabs.find((t) => t.id === state.activeId) ?? null;
  useEffect(() => {
    if (!editing) setAddress(active?.url ?? "");
  }, [active?.url, editing]);
  useEffect(() => () => void (noteTimer.current && clearTimeout(noteTimer.current)), []);
  // The phone's Back button goes back a page first, then closes the browser.
  useEffect(() => {
    if (!state.visible) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      const cur = browser.get();
      const tab = cur.tabs.find((t) => t.id === cur.activeId);
      if (tab?.canGoBack) browser.sendCommand(tab.id, "back");
      else browser.hide();
      return true;
    });
    return () => sub.remove();
  }, [state.visible]);

  const say = (text: string) => {
    setNote(text);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(""), 4000);
  };

  if (state.tabs.length === 0) return null;
  const shown = state.visible;

  const go = () => {
    setEditing(false);
    const ok = browser.open(address, {});
    if (!ok) say("That address can't be opened here.");
  };

  const askDownload = (tab: Tab, e: { url: string; userAgent: string; contentDisposition: string; mimeType: string }) => {
    Alert.alert("Download this file?", `${hostOf(e.url)}\n\nIt will be saved in your Downloads folder.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Download",
        onPress: () => {
          const name = nativeBrowser()?.download(e.url, e.userAgent, e.contentDisposition, e.mimeType);
          say(name ? `Downloading ${name}` : "This build can't download files yet.");
        },
      },
    ]);
    void tab;
  };

  const clearData = () =>
    Alert.alert("Clear browsing data?", "This signs you out of every website and removes cookies, saved site data and the cache. Open tabs stay open.", [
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
            placeholderTextColor="#9A8F8F"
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
      <View style={[styles.progress, { opacity: active?.loading ? 1 : 0 }]} />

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
                  command={state.command?.tabId === tab.id ? state.command.json : undefined}
                  onLoadStart={(e) => browser.update(tab.id, { loading: true, url: e.nativeEvent.url || tab.url })}
                  onLoadEnd={(e) =>
                    browser.update(tab.id, { loading: false, url: e.nativeEvent.url || tab.url, title: e.nativeEvent.title || hostOf(e.nativeEvent.url || tab.url), canGoBack: e.nativeEvent.canGoBack, canGoForward: e.nativeEvent.canGoForward })
                  }
                  onTitle={(e) => browser.update(tab.id, { title: e.nativeEvent.title || tab.title })}
                  onNewWindow={(e) => {
                    if (!browser.open(e.nativeEvent.url, { newTab: true })) say("That link can't be opened here.");
                  }}
                  onDownload={(e) => askDownload(tab, e.nativeEvent)}
                  onResult={(e) => browser.deliver(e.nativeEvent.id, e.nativeEvent.value)}
                  onBlocked={() => say("A page tried to open another app. Blocked.")}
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
        {note ? (
          <View style={styles.toast}>
            <Text style={styles.toastText}>{note}</Text>
          </View>
        ) : null}
      </View>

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
          style={styles.askBtn}
        >
          <MaterialIcons name="auto-awesome" size={18} color="#FFFFFF" />
          <Text style={styles.askText}>Ask Diablo</Text>
        </Pressable>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Tabs, ${state.tabs.length} open`} onPress={() => setTabsOpen(true)} style={styles.tabsBtn}>
          <Text style={styles.tabsText}>{state.tabs.length}</Text>
        </Pressable>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="More" onPress={() => setMenuOpen(true)} style={styles.iconBtn}>
          <MaterialIcons name="more-vert" size={24} color={INK} />
        </Pressable>
      </View>

      <Modal visible={tabsOpen} transparent animationType="fade" onRequestClose={() => setTabsOpen(false)}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close tabs" style={styles.sheetBackdrop} onPress={() => setTabsOpen(false)}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Tabs</Text>
            {state.tabs.map((t) => (
              <View key={t.id} style={styles.tabRow}>
                <Pressable
                  android_disableSound
                  accessibilityRole="button"
                  onPress={() => {
                    browser.switchTo(t.id);
                    setTabsOpen(false);
                  }}
                  style={{ flex: 1 }}
                >
                  <Text numberOfLines={1} style={[styles.tabTitle, t.id === state.activeId && { color: RED }]}>
                    {t.title || hostOf(t.url)}
                  </Text>
                  <Text numberOfLines={1} style={styles.tabUrl}>{hostOf(t.url)}</Text>
                </Pressable>
                <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Close ${t.title}`} hitSlop={8} onPress={() => browser.close(t.id)} style={styles.iconBtn}>
                  <MaterialIcons name="close" size={20} color={INK} />
                </Pressable>
              </View>
            ))}
            <Pressable
              android_disableSound
              accessibilityRole="button"
              disabled={state.tabs.length >= MAX_TABS}
              onPress={() => {
                setTabsOpen(false);
                browser.open(HOME_URL, { newTab: true });
              }}
              style={[styles.newTab, state.tabs.length >= MAX_TABS && { opacity: 0.4 }]}
            >
              <MaterialIcons name="add" size={20} color={RED} />
              <Text style={styles.newTabText}>{state.tabs.length >= MAX_TABS ? `Limit of ${MAX_TABS} tabs reached` : "New tab"}</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close menu" style={styles.sheetBackdrop} onPress={() => setMenuOpen(false)}>
          <View style={styles.sheet}>
            <Pressable
              android_disableSound
              accessibilityRole="button"
              onPress={() => {
                setMenuOpen(false);
                clearData();
              }}
              style={styles.tabRow}
            >
              <MaterialIcons name="delete-outline" size={22} color={INK} />
              <Text style={[styles.tabTitle, { marginLeft: 10 }]}>Clear browsing data</Text>
            </Pressable>
            <Pressable
              android_disableSound
              accessibilityRole="button"
              onPress={() => {
                setMenuOpen(false);
                browser.closeAll();
              }}
              style={styles.tabRow}
            >
              <MaterialIcons name="tab-unselected" size={22} color={INK} />
              <Text style={[styles.tabTitle, { marginLeft: 10 }]}>Close all tabs</Text>
            </Pressable>
            <Text style={styles.sheetNote}>
              You can take over at any time: this is a normal browser. Some sites, such as Google sign-in, refuse to work inside any app's browser.
            </Text>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: "#FFFFFF", bottom: 0, left: 0, position: "absolute", right: 0, top: 0, zIndex: 40 },
  hidden: { left: -5000, right: 5000 },
  offscreen: { left: -5000, right: 5000 },
  topBar: { alignItems: "center", flexDirection: "row", gap: 6, paddingHorizontal: 8, paddingVertical: 6 },
  iconBtn: { alignItems: "center", height: 40, justifyContent: "center", width: 40 },
  addressBox: { backgroundColor: "#F4EFEF", borderRadius: 999, flex: 1, paddingHorizontal: 14 },
  addressInput: { color: INK, fontSize: 15, paddingVertical: 8 },
  progress: { backgroundColor: RED, height: 2 },
  bottomBar: { alignItems: "center", borderTopColor: "#EEE5E5", borderTopWidth: 1, flexDirection: "row", gap: 4, paddingHorizontal: 8, paddingVertical: 6 },
  askBtn: { alignItems: "center", backgroundColor: RED, borderRadius: 999, flex: 1, flexDirection: "row", gap: 6, justifyContent: "center", marginHorizontal: 4, paddingVertical: 10 },
  askText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  tabsBtn: { alignItems: "center", borderColor: INK, borderRadius: 6, borderWidth: 2, height: 26, justifyContent: "center", marginHorizontal: 8, width: 26 },
  tabsText: { color: INK, fontSize: 13, fontWeight: "700" },
  missing: { alignItems: "center", flex: 1, justifyContent: "center", padding: 24 },
  missingText: { color: "#6B5F5F", fontSize: 15, lineHeight: 22, textAlign: "center" },
  toast: { alignSelf: "center", backgroundColor: "#231113", borderRadius: 12, bottom: 16, paddingHorizontal: 14, paddingVertical: 8, position: "absolute" },
  toastText: { color: "#FFFFFF", fontSize: 13 },
  sheetBackdrop: { backgroundColor: "rgba(0,0,0,0.35)", flex: 1, justifyContent: "flex-end" },
  sheet: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18 },
  sheetTitle: { color: INK, fontSize: 18, fontWeight: "700", marginBottom: 8 },
  sheetNote: { color: "#6B5F5F", fontSize: 13, lineHeight: 19, marginTop: 10 },
  tabRow: { alignItems: "center", flexDirection: "row", paddingVertical: 10 },
  tabTitle: { color: INK, fontSize: 16, fontWeight: "600" },
  tabUrl: { color: "#8A7E7E", fontSize: 13 },
  newTab: { alignItems: "center", flexDirection: "row", gap: 8, paddingVertical: 12 },
  newTabText: { color: RED, fontSize: 15, fontWeight: "700" },
});
