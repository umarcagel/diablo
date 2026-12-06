import { MaterialIcons } from "@expo/vector-icons";
import { Children, useEffect, useRef, type ReactNode } from "react";
import { Animated, Modal, Pressable, ScrollView, StyleSheet, Text, View, type DimensionValue } from "react-native";

import { LOOK } from "@/constants/look";
import { NAV_PAD } from "@/constants/nav";

type Glyph = keyof typeof MaterialIcons.glyphMap;

/**
 * The one pop-up the whole app uses: a quiet card that slides up from the bottom, with a handle, a title and tidy rows.
 * Only as tall as its content (up to `maxHeight`), so the page behind stays visible. Tap outside or press Back to close.
 */
export function Sheet({ visible, title, onClose, children, maxHeight = "72%" }: { visible: boolean; title?: string; onClose: () => void; children: ReactNode; maxHeight?: DimensionValue }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (visible) Animated.timing(t, { toValue: 1, duration: 200, useNativeDriver: true }).start();
    else t.setValue(0);
  }, [visible, t]);
  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.fill}>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: t }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.dim} />
        </Animated.View>
        <Animated.View style={[styles.sheet, { maxHeight, opacity: t, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }] }]}>
          <View style={styles.handle} />
          {title ? <Text style={styles.title}>{title}</Text> : null}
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
  dim: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.28)" },
  sheet: { backgroundColor: LOOK.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, elevation: 16, paddingHorizontal: 16, paddingTop: 8 },
  handle: { alignSelf: "center", backgroundColor: LOOK.line, borderRadius: 999, height: 4, marginBottom: 12, width: 36 },
  title: { color: LOOK.ink, fontFamily: LOOK.serif, fontSize: 20, marginBottom: 12, paddingHorizontal: 4 },
  group: { marginBottom: 12 },
  caption: { color: LOOK.muted, fontSize: 12, fontWeight: "600", letterSpacing: 1, marginBottom: 6, paddingHorizontal: 4, textTransform: "uppercase" },
  card: { backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 16, borderWidth: 1, overflow: "hidden" },
  line: { borderTopColor: LOOK.line, borderTopWidth: 1 },
  row: { alignItems: "center", flexDirection: "row", gap: 12, minHeight: 52, paddingHorizontal: 14, paddingVertical: 10 },
  label: { fontSize: 16, fontWeight: "500" },
  hint: { color: LOOK.muted, fontSize: 13, lineHeight: 18 },
});
