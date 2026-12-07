import { MaterialIcons } from "@expo/vector-icons";
import { Children, useEffect, useRef, type ReactNode } from "react";
import { Animated, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, View, type DimensionValue } from "react-native";

import { LOOK } from "@/constants/look";
import { NAV_PAD } from "@/constants/nav";

type Glyph = keyof typeof MaterialIcons.glyphMap;

/**
 * The one pop-up the whole app uses: a quiet card that slides up from the bottom, with a handle, a title and tidy rows.
 * Only as tall as its content (up to `maxHeight`), so the page behind stays visible. Tap outside or press Back to close.
 */
export function Sheet({ visible, title, onClose, children, maxHeight = "72%" }: { visible: boolean; title?: string; onClose: () => void; children: ReactNode; maxHeight?: DimensionValue }) {
  const t = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    drag.setValue(0);
    if (visible) Animated.timing(t, { toValue: 1, duration: 200, useNativeDriver: true }).start();
    else t.setValue(0);
  }, [visible, t, drag]);
  // Pull the top of the card down to close it; let go early and it springs back.
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 4,
      onPanResponderMove: (_e, g) => drag.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > 70 || g.vy > 0.9) closeRef.current();
        else Animated.spring(drag, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
      },
      onPanResponderTerminate: () => Animated.spring(drag, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start(),
    }),
  ).current;
  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.fill}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.dim, { opacity: t }]} />
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={StyleSheet.absoluteFill} />
        <Animated.View style={[styles.sheet, { maxHeight, opacity: t, transform: [{ translateY: Animated.add(t.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }), drag) }] }]}>
          <View {...pan.panHandlers} style={styles.top}>
            <View style={styles.handle} />
            <View style={styles.titleRow}>
              <Text numberOfLines={1} style={styles.title}>{title ?? ""}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={onClose} style={styles.x}>
                <MaterialIcons name="close" size={20} color={LOOK.soft} />
              </Pressable>
            </View>
          </View>
          <ScrollView bounces={false} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: NAV_PAD }}>
            {children}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

/** A small caption and a rounded card holding rows, with thin lines between them. */
export function SheetGroup({ title, children }: { title?: string; children: ReactNode }) {
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View style={styles.group}>
      {title ? <Text style={styles.caption}>{title}</Text> : null}
      <View style={styles.card}>
        {rows.map((r, i) => (
          <View key={i} style={i > 0 ? styles.line : undefined}>
            {r}
          </View>
        ))}
      </View>
    </View>
  );
}

/** One row: a thin icon, a label, an optional hint and an optional tick or custom right side. */
export function SheetRow({ icon, label, hint, onPress, danger, selected, right, disabled }: { icon?: Glyph; label: string; hint?: string; onPress?: () => void; danger?: boolean; selected?: boolean; right?: ReactNode; disabled?: boolean }) {
  const colour = danger ? LOOK.danger : LOOK.ink;
  return (
    <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={label} disabled={disabled || !onPress} onPress={onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: LOOK.chip }, disabled && { opacity: 0.4 }]}>
      {icon ? <MaterialIcons name={icon} size={22} color={danger ? LOOK.danger : LOOK.folderDark} /> : null}
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={[styles.label, { color: colour }]}>{label}</Text>
        {hint ? <Text numberOfLines={2} style={styles.hint}>{hint}</Text> : null}
      </View>
      {right ?? (selected ? <MaterialIcons name="check" size={22} color={LOOK.accent} /> : null)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: "flex-end" },
  dim: { backgroundColor: "rgba(0,0,0,0.28)" },
  top: { paddingBottom: 4 },
  titleRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: 36, paddingHorizontal: 4 },
  x: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, height: 32, justifyContent: "center", width: 32 },
  sheet: { backgroundColor: LOOK.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, elevation: 16, paddingHorizontal: 16, paddingTop: 8 },
  handle: { alignSelf: "center", backgroundColor: LOOK.line, borderRadius: 999, height: 4, marginBottom: 6, marginTop: 2, width: 36 },
  title: { color: LOOK.ink, flex: 1, fontFamily: LOOK.serif, fontSize: 20, paddingRight: 8 },
  group: { marginBottom: 12 },
  caption: { color: LOOK.muted, fontSize: 12, fontWeight: "600", letterSpacing: 1, marginBottom: 6, paddingHorizontal: 4, textTransform: "uppercase" },
  card: { backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 16, borderWidth: 1, overflow: "hidden" },
  line: { borderTopColor: LOOK.line, borderTopWidth: 1 },
  row: { alignItems: "center", flexDirection: "row", gap: 12, minHeight: 52, paddingHorizontal: 14, paddingVertical: 10 },
  label: { fontSize: 16, fontWeight: "500" },
  hint: { color: LOOK.muted, fontSize: 13, lineHeight: 18 },
});
