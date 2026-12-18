import { MaterialIcons } from "@expo/vector-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Image, PanResponder, Pressable, StatusBar, StyleSheet, Text, TextInput, View } from "react-native";

import { PcScreenView } from "@/components/pc-screen-view";
import { ScreenFade } from "@/components/screen-fade";
import { SCREEN_PANEL } from "@/constants/screen";
import { ask } from "@/lib/link";
import { nativeVoid } from "@/lib/phone-control";
import { accelerate, createSender, type RemoteAction } from "@/shared/pc-remote";
import type { Peer } from "@/shared/link";

type Tab = "pad" | "keys" | "screen" | "remote";
const TABS: Array<{ id: Tab; icon: "mouse" | "keyboard" | "desktop-windows" | "settings-remote"; label: string }> = [
  { id: "pad", icon: "mouse", label: "Touchpad" },
  { id: "keys", icon: "keyboard", label: "Keyboard" },
  { id: "screen", icon: "desktop-windows", label: "Screen" },
  { id: "remote", icon: "settings-remote", label: "Remote" },
];

const KEY_ROWS: Array<Array<{ icon?: "keyboard-return" | "backspace" | "keyboard-tab" | "keyboard-arrow-up" | "keyboard-arrow-down" | "keyboard-arrow-left" | "keyboard-arrow-right"; label?: string; key: string }>> = [
  [{ icon: "keyboard-return", key: "enter" }, { icon: "backspace", key: "back" }, { label: "Del", key: "del" }, { label: "Esc", key: "esc" }, { icon: "keyboard-tab", key: "tab" }],
  [{ icon: "keyboard-arrow-left", key: "left" }, { icon: "keyboard-arrow-up", key: "up" }, { icon: "keyboard-arrow-down", key: "down" }, { icon: "keyboard-arrow-right", key: "right" }],
  [{ label: "Alt+Tab", key: "alt+tab" }, { label: "Win", key: "win" }, { label: "Copy", key: "ctrl+c" }, { label: "Paste", key: "ctrl+v" }, { label: "All", key: "ctrl+a" }, { label: "Undo", key: "ctrl+z" }],
];

/** Uses a paired PC like a mouse, a keyboard, a remote and a screen. The PC has to switch it on first. */
export function PcRemotePanel({ peer, onClose }: { peer: Peer; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("pad");
  const [problem, setProblem] = useState("");
  const [text, setText] = useState("");
  const [shot, setShot] = useState<{ uri: string; w: number; h: number } | null>(null);
  const [box, setBox] = useState({ w: 1, h: 1 });
  const [full, setFull] = useState(false);
  const [land, setLand] = useState(true);

  const sender = useMemo(
    () =>
      createSender(
        async (batch) => {
          const r = await ask(peer, batch.length === 1 ? { op: "rinput", ...batch[0] } : { op: "rinput", batch });
          if (r.ok) setProblem("");
          return { ok: r.ok, error: r.error };
        },
        (m) => setProblem(m),
      ),
    [peer],
  );
  const act = (a: RemoteAction) => sender.push(a, true);
  // Move to the spot and click as one pair (a tap used to only move the cursor).
  const tap = (x: number, y: number, b: "l" | "r") => { sender.push({ k: "abs", x, y }); sender.push({ k: "click", b }, true); };

  // Full-screen: the phone turns sideways so the whole PC screen fits; back goes one step (out of full-screen).
  useEffect(() => {
    if (!full) return;
    try { nativeVoid("screenTurn", land); } catch { /* the picture still works upright */ }
    return () => { try { nativeVoid("screenTurn", false); } catch { /* ignore */ } };
  }, [full, land]);
  useEffect(() => {
    if (!full) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { setFull(false); return true; });
    return () => sub.remove();
  }, [full]);

  // The touchpad: one finger moves, a tap clicks, two fingers scroll, a two-finger tap is a right click.
  const pad = useRef({ lastX: 0, lastY: 0, t0: 0, moved: 0, maxTouches: 1, scrollAcc: 0 });
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          const p = pad.current;
          p.lastX = 0; p.lastY = 0; p.t0 = Date.now(); p.moved = 0; p.maxTouches = e.nativeEvent.touches.length || 1; p.scrollAcc = 0;
        },
        onPanResponderMove: (e, g) => {
          const p = pad.current;
          const n = e.nativeEvent.touches.length || 1;
          if (n > p.maxTouches) p.maxTouches = n;
          const dx = g.dx - p.lastX, dy = g.dy - p.lastY;
          p.lastX = g.dx; p.lastY = g.dy; p.moved += Math.abs(dx) + Math.abs(dy);
          if (n >= 2) {
            p.scrollAcc += dy;
            if (Math.abs(p.scrollAcc) > 14) { sender.push({ k: "scroll", dy: -Math.round(p.scrollAcc / 14) }); p.scrollAcc = 0; }
          } else {
            const a = accelerate(dx, dy);
            if (a.dx || a.dy) sender.push({ k: "move", dx: a.dx, dy: a.dy });
          }
        },
        onPanResponderRelease: () => {
          const p = pad.current;
          if (Date.now() - p.t0 < 260 && p.moved < 10) sender.push({ k: "click", b: p.maxTouches >= 2 ? "r" : "l" }, true);
        },
      }),
    [sender],
  );

  // The screen: a fresh picture a few times a second while this tab is open.
  useEffect(() => {
    if (tab !== "screen" && !full) return;
    let alive = true;
    (async () => {
      while (alive) {
        const t0 = Date.now();
        const r = await ask(peer, { op: "rscreen", w: full ? 1100 : 720 });
        if (!alive) return;
        if (r.ok && typeof r.img === "string") { setShot({ uri: `data:image/jpeg;base64,${r.img}`, w: Number(r.w) || 16, h: Number(r.h) || 9 }); setProblem(""); }
        else setProblem(r.error || "The PC did not answer.");
        await new Promise((res) => setTimeout(res, Math.max(150, 330 - (Date.now() - t0))));
      }
    })();
    return () => { alive = false; };
  }, [tab, peer, full]);

  const sendText = (enter: boolean) => {
    if (!text) return;
    sender.push({ k: "text", text }, true);
    if (enter) setTimeout(() => sender.push({ k: "key", key: "enter" }, true), 250);
    setText("");
  };

  const IconBtn = ({ icon, label, onPress, big }: { icon: React.ComponentProps<typeof MaterialIcons>["name"]; label: string; onPress: () => void; big?: boolean }) => (
    <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[styles.btn, big && styles.btnBig]}>
      <MaterialIcons name={icon} size={big ? 30 : 24} color="#A31621" />
    </Pressable>
  );

  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={styles.panel}>
        <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <Text numberOfLines={1} style={styles.title}>{peer.name}</Text>
          <View style={{ flex: 1 }} />
          {TABS.map((t) => (
            <Pressable key={t.id} android_disableSound accessibilityRole="button" accessibilityLabel={t.label} onPress={() => setTab(t.id)} style={[styles.tab, tab === t.id && styles.tabOn]}>
              <MaterialIcons name={t.icon} size={22} color={tab === t.id ? "#FFFFFF" : "#A31621"} />
            </Pressable>
          ))}
        </View>

        {problem ? <Text style={styles.problem}>{problem}</Text> : null}

        {tab === "pad" ? (
          <View style={{ flex: 1, gap: 12 }}>
            <View style={styles.pad} {...responder.panHandlers}>
              <MaterialIcons name="touch-app" size={34} color="#E7E4DE" />
              <Text style={styles.hint}>Slide to move · tap to click · two fingers to scroll · two-finger tap for right click</Text>
            </View>
            <View style={styles.row}>
              <IconBtn icon="mouse" label="Left click" big onPress={() => act({ k: "click", b: "l" })} />
              <IconBtn icon="ads-click" label="Double click" big onPress={() => act({ k: "click", b: "d" })} />
              <IconBtn icon="more-horiz" label="Right click" big onPress={() => act({ k: "click", b: "r" })} />
              <IconBtn icon="keyboard-arrow-up" label="Scroll up" big onPress={() => act({ k: "scroll", dy: 3 })} />
              <IconBtn icon="keyboard-arrow-down" label="Scroll down" big onPress={() => act({ k: "scroll", dy: -3 })} />
            </View>
          </View>
        ) : null}

        {tab === "keys" ? (
          <View style={{ gap: 12 }}>
            <TextInput value={text} onChangeText={setText} multiline placeholder="Type or dictate here, then send it to the PC" placeholderTextColor="#A19D96" style={styles.input} />
            <View style={styles.row}>
              <IconBtn icon="send" label="Send the text" onPress={() => sendText(false)} />
              <IconBtn icon="subdirectory-arrow-left" label="Send the text and press Enter" onPress={() => sendText(true)} />
              <IconBtn icon="delete-outline" label="Clear" onPress={() => setText("")} />
            </View>
            {KEY_ROWS.map((row, i) => (
              <View key={i} style={styles.row}>
                {row.map((k) => (
                  <Pressable key={k.key} android_disableSound accessibilityRole="button" accessibilityLabel={k.label ?? k.key} onPress={() => act({ k: "key", key: k.key })} style={styles.key}>
                    {k.icon ? <MaterialIcons name={k.icon} size={22} color="#1F1D1B" /> : <Text style={styles.keyText}>{k.label}</Text>}
                  </Pressable>
                ))}
              </View>
            ))}
          </View>
        ) : null}

        {tab === "screen" ? (
          <View style={{ flex: 1, alignItems: "center", gap: 8 }}>
            {shot ? (
              <Pressable
                onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
                onPress={(e) => tap(Math.min(1, Math.max(0, e.nativeEvent.locationX / box.w)), Math.min(1, Math.max(0, e.nativeEvent.locationY / box.h)), "l")}
                onLongPress={(e) => tap(Math.min(1, Math.max(0, e.nativeEvent.locationX / box.w)), Math.min(1, Math.max(0, e.nativeEvent.locationY / box.h)), "r")}
                style={{ width: "100%", aspectRatio: shot.w / shot.h }}
              >
                <Image source={{ uri: shot.uri }} style={{ width: "100%", height: "100%", borderRadius: 8 }} resizeMode="stretch" />
              </Pressable>
            ) : <Text style={styles.hint}>Looking at the PC screen…</Text>}
            <Text style={styles.hint}>Tap to click · hold for right click. A few pictures a second, not video.</Text>
            <View style={styles.row}>
              <IconBtn icon="fullscreen" label="Full screen" onPress={() => { setLand(true); setFull(true); }} />
              <IconBtn icon="keyboard-arrow-up" label="Scroll up" onPress={() => act({ k: "scroll", dy: 3 })} />
              <IconBtn icon="keyboard-arrow-down" label="Scroll down" onPress={() => act({ k: "scroll", dy: -3 })} />
              <IconBtn icon="keyboard" label="Keyboard" onPress={() => setTab("keys")} />
            </View>
          </View>
        ) : null}

        {tab === "remote" ? (
          <View style={{ gap: 16 }}>
            <Text style={styles.section}>Music and video</Text>
            <View style={styles.row}>
              <IconBtn icon="skip-previous" label="Previous" big onPress={() => act({ k: "key", key: "prev" })} />
              <IconBtn icon="play-arrow" label="Play or pause" big onPress={() => act({ k: "key", key: "playpause" })} />
              <IconBtn icon="skip-next" label="Next" big onPress={() => act({ k: "key", key: "next" })} />
            </View>
            <View style={styles.row}>
              <IconBtn icon="volume-down" label="Volume down" big onPress={() => act({ k: "key", key: "voldown" })} />
              <IconBtn icon="volume-off" label="Mute" big onPress={() => act({ k: "key", key: "mute" })} />
              <IconBtn icon="volume-up" label="Volume up" big onPress={() => act({ k: "key", key: "volup" })} />
            </View>
            <Text style={styles.section}>Slides</Text>
            <View style={styles.row}>
              <IconBtn icon="arrow-back" label="Previous slide" big onPress={() => act({ k: "key", key: "left" })} />
              <IconBtn icon="slideshow" label="Start the slideshow" big onPress={() => act({ k: "key", key: "f5" })} />
              <IconBtn icon="arrow-forward" label="Next slide" big onPress={() => act({ k: "key", key: "right" })} />
              <IconBtn icon="close" label="End the slideshow" big onPress={() => act({ k: "key", key: "esc" })} />
            </View>
          </View>
        ) : null}
      </View>
      {full ? (
        <>
          <StatusBar hidden />
          <PcScreenView shot={shot} landscape={land} onTap={tap} onRotate={() => setLand((v) => !v)} onKeys={() => { setFull(false); setTab("keys"); }} onClose={() => setFull(false)} />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  title: { color: "#1F1D1B", flexShrink: 1, fontFamily: "serif", fontSize: 20 },
  tab: { alignItems: "center", borderRadius: 12, height: 40, justifyContent: "center", width: 40 },
  tabOn: { backgroundColor: "#A31621" },
  problem: { backgroundColor: "#F0EEE9", borderRadius: 12, color: "#A31621", fontSize: 13, marginBottom: 8, padding: 10 },
  pad: { alignItems: "center", backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, flex: 1, gap: 8, justifyContent: "center", padding: 16 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18, textAlign: "center" },
  row: { alignItems: "center", flexDirection: "row", gap: 12, justifyContent: "center" },
  btn: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 12, height: 48, justifyContent: "center", width: 48 },
  btnBig: { height: 58, width: 58 },
  input: { backgroundColor: "#F9F8F5", borderRadius: 12, color: "#1F1D1B", fontSize: 16, maxHeight: 140, minHeight: 80, padding: 12, textAlignVertical: "top" },
  key: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 12, height: 44, justifyContent: "center", minWidth: 46, paddingHorizontal: 10 },
  keyText: { color: "#1F1D1B", fontSize: 13, fontWeight: "600" },
  section: { color: "#1F1D1B", fontSize: 15, fontWeight: "700" },
});
