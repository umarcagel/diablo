import { MaterialIcons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { Image, PanResponder, Pressable, StyleSheet, View } from "react-native";

import { clampView, fitBox, toPc, zoomAt, type View as Zoom } from "@/shared/pc-remote";

type Shot = { uri: string; w: number; h: number };

/**
 * The PC screen, full size. Tap clicks, hold right-clicks, pinch zooms, a dragged finger moves a zoomed picture.
 * The picture is a few photos a second, so a tap shows a small ring where it landed.
 */
export function PcScreenView({ shot, landscape, onTap, onRotate, onKeys, onClose }: {
  shot: Shot | null; landscape: boolean;
  onTap: (x: number, y: number, b: "l" | "r") => void; onRotate: () => void; onKeys: () => void; onClose: () => void;
}) {
  const [size, setSize] = useState({ w: 1, h: 1 });
  const [view, setView] = useState<Zoom>({ scale: 1, tx: 0, ty: 0 });
  const [ring, setRing] = useState<{ x: number; y: number; k: number } | null>(null);
  const ref = useRef<View>(null);
  const org = useRef({ x: 0, y: 0 });
  const live = useRef({ view, size, shot, onTap });
  live.current = { view, size, shot, onTap };
  const g = useRef({ t0: 0, moved: 0, n: 1, x0: 0, y0: 0, lx: 0, ly: 0, ld: 0, pinched: false, longDone: false, timer: null as ReturnType<typeof setTimeout> | null, k: 0 });

  useEffect(() => { setView({ scale: 1, tx: 0, ty: 0 }); }, [landscape]);
  useEffect(() => { if (!ring) return; const t = setTimeout(() => setRing(null), 380); return () => clearTimeout(t); }, [ring]);

  const box = shot ? fitBox(size.w, size.h, shot.w, shot.h) : { w: size.w, h: size.h };

  const tapAt = (px: number, py: number, b: "l" | "r") => {
    const L = live.current;
    const bx = L.shot ? fitBox(L.size.w, L.size.h, L.shot.w, L.shot.h) : null;
    if (!bx) return;
    const p = toPc(px, py, L.size.w, L.size.h, bx.w, bx.h, L.view);
    if (!p) return;
    L.onTap(p.x, p.y, b);
    setRing({ x: px, y: py, k: ++g.current.k });
  };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const t = e.nativeEvent.touches, s = g.current;
        const x = (t[0]?.pageX ?? 0) - org.current.x, y = (t[0]?.pageY ?? 0) - org.current.y;
        s.t0 = Date.now(); s.moved = 0; s.n = t.length || 1; s.x0 = x; s.y0 = y; s.lx = x; s.ly = y; s.ld = 0; s.pinched = false; s.longDone = false;
        if (s.timer) clearTimeout(s.timer);
        s.timer = setTimeout(() => { if (s.moved < 10 && !s.pinched && s.n === 1) { s.longDone = true; tapAt(s.x0, s.y0, "r"); } }, 550);
      },
      onPanResponderMove: (e) => {
        const t = e.nativeEvent.touches, s = g.current, L = live.current;
        const bx = L.shot ? fitBox(L.size.w, L.size.h, L.shot.w, L.shot.h) : { w: L.size.w, h: L.size.h };
        if (t.length >= 2) {
          s.pinched = true;
          const cx = (t[0].pageX + t[1].pageX) / 2 - org.current.x, cy = (t[0].pageY + t[1].pageY) / 2 - org.current.y;
          const d = Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY);
          if (s.n >= 2 && s.ld > 0 && d > 0) {
            let v = zoomAt(L.view, d / s.ld, cx, cy, L.size.w, L.size.h);
            v = { ...v, tx: v.tx + (cx - s.lx), ty: v.ty + (cy - s.ly) };
            setView(clampView(v, L.size.w, L.size.h, bx.w, bx.h));
          }
          s.n = t.length; s.ld = d; s.lx = cx; s.ly = cy;
          return;
        }
        const x = (t[0]?.pageX ?? 0) - org.current.x, y = (t[0]?.pageY ?? 0) - org.current.y;
        if (s.n >= 2) { s.n = 1; s.lx = x; s.ly = y; return; }
        s.moved += Math.abs(x - s.lx) + Math.abs(y - s.ly);
        if (L.view.scale > 1 && s.moved > 10) setView(clampView({ ...L.view, tx: L.view.tx + (x - s.lx), ty: L.view.ty + (y - s.ly) }, L.size.w, L.size.h, bx.w, bx.h));
        s.lx = x; s.ly = y;
      },
      onPanResponderRelease: () => {
        const s = g.current;
        if (s.timer) { clearTimeout(s.timer); s.timer = null; }
        if (!s.pinched && !s.longDone && s.moved < 12 && Date.now() - s.t0 < 450) tapAt(s.x0, s.y0, "l");
      },
      onPanResponderTerminate: () => { const s = g.current; if (s.timer) { clearTimeout(s.timer); s.timer = null; } },
    }),
  ).current;

  return (
    <View style={styles.root}>
      <View
        ref={ref}
        style={styles.stage}
        onLayout={(e) => {
          setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });
          setTimeout(() => ref.current?.measureInWindow((x, y) => { org.current = { x, y }; }), 30);
        }}
        {...pan.panHandlers}
      >
        {shot ? (
          <Image
            source={{ uri: shot.uri }}
            resizeMode="stretch"
            style={{ width: box.w, height: box.h, transform: [{ translateX: view.tx }, { translateY: view.ty }, { scale: view.scale }] }}
          />
        ) : null}
        {ring ? <View pointerEvents="none" key={ring.k} style={[styles.ring, { left: ring.x - 16, top: ring.y - 16 }]} /> : null}
      </View>
      <View style={styles.bar}>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.btn}>
          <MaterialIcons name="arrow-back" size={22} color="#FFFFFF" />
        </Pressable>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={landscape ? "Upright" : "Turn sideways"} onPress={onRotate} style={styles.btn}>
          <MaterialIcons name="screen-rotation" size={22} color="#FFFFFF" />
        </Pressable>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Fit the screen" onPress={() => setView({ scale: 1, tx: 0, ty: 0 })} style={styles.btn}>
          <MaterialIcons name="zoom-out-map" size={22} color="#FFFFFF" />
        </Pressable>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Keyboard" onPress={onKeys} style={styles.btn}>
          <MaterialIcons name="keyboard" size={22} color="#FFFFFF" />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFillObject, backgroundColor: "#000000" },
  stage: { alignItems: "center", flex: 1, justifyContent: "center", overflow: "hidden" },
  bar: { flexDirection: "row", gap: 8, position: "absolute", right: 12, top: 12 },
  btn: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.45)", borderRadius: 12, height: 40, justifyContent: "center", width: 40 },
  ring: { borderColor: "#A31621", borderRadius: 16, borderWidth: 3, height: 32, position: "absolute", width: 32 },
});
