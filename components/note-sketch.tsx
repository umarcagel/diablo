import { MaterialIcons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useRef, useState } from "react";
import { PanResponder, StyleSheet, Text, View } from "react-native";
import { Press as Pressable } from "@/components/press";
import Svg, { Path } from "react-native-svg";

import { LOOK } from "@/constants/look";
import { NAV_PAD } from "@/constants/nav";
import type { Sketch, Stroke } from "@/shared/note-attachments";

const PENS = [LOOK.ink, LOOK.accent, LOOK.danger];
const W = 320;
const H = 420;

/** Shows a sketch (drawn strokes, optionally over a picture). */
export function SketchView({ sketch, width }: { sketch: Sketch; width: number }) {
  const h = Math.round((width * sketch.h) / sketch.w);
  return (
    <View style={{ width, height: h, borderRadius: 8, overflow: "hidden", backgroundColor: LOOK.card }}>
      {sketch.bg ? <Image source={{ uri: sketch.bg }} style={StyleSheet.absoluteFill} contentFit="contain" /> : null}
      <Svg width={width} height={h} viewBox={`0 0 ${sketch.w} ${sketch.h}`}>
        {sketch.strokes.map((s, i) => (
          <Path key={i} d={s.d} stroke={s.c} strokeWidth={s.w} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        ))}
      </Svg>
    </View>
  );
}

/** A full-screen drawing pad. Finger to draw; Done keeps it in the note. */
export function SketchPad({ bg, onDone, onCancel }: { bg?: string; onDone: (s: Sketch) => void; onCancel: () => void }) {
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [pen, setPen] = useState(0);
  const [size, setSize] = useState({ w: W, h: H });
  const live = useRef<string>("");
  const [, bump] = useState(0);
  const penRef = useRef(pen);
  penRef.current = pen;
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const sx = (x: number) => Math.round((x / sizeRef.current.w) * W * 10) / 10;
  const sy = (y: number) => Math.round((y / sizeRef.current.h) * H * 10) / 10;

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        live.current = `M ${sx(e.nativeEvent.locationX)} ${sy(e.nativeEvent.locationY)} l 0.1 0.1`;
        bump((n) => n + 1);
      },
      onPanResponderMove: (e) => {
        live.current += ` L ${sx(e.nativeEvent.locationX)} ${sy(e.nativeEvent.locationY)}`;
        bump((n) => n + 1);
      },
      onPanResponderRelease: () => {
        const d = live.current;
        live.current = "";
        if (d) setStrokes((s) => [...s, { c: PENS[penRef.current], w: 3, d }]);
      },
    }),
  ).current;

  return (
    <View style={styles.wrap}>
      <View style={styles.bar}>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Cancel" onPress={onCancel} style={styles.icon}>
          <MaterialIcons name="close" size={24} color={LOOK.ink} />
        </Pressable>
        <Text style={styles.title}>Sketch</Text>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Undo" onPress={() => setStrokes((s) => s.slice(0, -1))} style={styles.icon}>
          <MaterialIcons name="undo" size={24} color={LOOK.ink} />
        </Pressable>
        <Pressable android_disableSound accessibilityRole="button" onPress={() => onDone({ w: W, h: H, strokes, ...(bg ? { bg } : {}) })} style={[styles.done, !strokes.length && { opacity: 0.4 }]} disabled={!strokes.length}>
          <Text style={styles.doneText}>Done</Text>
        </Pressable>
      </View>
      <View style={styles.canvas} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width || W, h: e.nativeEvent.layout.height || H })} {...responder.panHandlers}>
        {bg ? <Image source={{ uri: bg }} style={StyleSheet.absoluteFill} contentFit="contain" /> : null}
        <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" pointerEvents="none">
          {strokes.map((s, i) => (
            <Path key={i} d={s.d} stroke={s.c} strokeWidth={s.w} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          ))}
          {live.current ? <Path d={live.current} stroke={PENS[pen]} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" /> : null}
        </Svg>
      </View>
      <View style={styles.pens}>
        {PENS.map((c, i) => (
          <Pressable key={c} android_disableSound accessibilityRole="button" accessibilityLabel={`Pen ${i + 1}`} onPress={() => setPen(i)} style={[styles.pen, { backgroundColor: c }, pen === i && styles.penOn]} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { ...StyleSheet.absoluteFillObject, backgroundColor: LOOK.bg, paddingBottom: NAV_PAD, paddingHorizontal: 16, paddingTop: 36 },
  bar: { alignItems: "center", flexDirection: "row", gap: 8, minHeight: 48 },
  title: { color: LOOK.ink, flex: 1, fontSize: 18, fontWeight: "700" },
  icon: { alignItems: "center", height: 44, justifyContent: "center", width: 44 },
  done: { alignItems: "center", backgroundColor: LOOK.accent, borderRadius: 999, justifyContent: "center", minHeight: 44, paddingHorizontal: 16 },
  doneText: { color: LOOK.card, fontSize: 15, fontWeight: "600" },
  canvas: { backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 12, borderWidth: 1, flex: 1, marginVertical: 8, overflow: "hidden" },
  pens: { flexDirection: "row", gap: 16, justifyContent: "center", paddingVertical: 8 },
  pen: { borderRadius: 999, height: 36, width: 36 },
  penOn: { borderColor: LOOK.muted, borderWidth: 3 },
});
