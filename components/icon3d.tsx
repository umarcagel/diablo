import { MaterialIcons } from "@expo/vector-icons";
import { useRef } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";

import { LIFT, LOOK } from "@/constants/look";
import type { Kind } from "@/shared/files";
import { ICONS } from "@/shared/files";

type Glyph = keyof typeof MaterialIcons.glyphMap;
export type Tone = "accent" | "blue" | "green" | "sky" | "slate";
const TONE: Record<Tone, string> = { accent: LOOK.accent, blue: LOOK.folderDark, green: LOOK.good, sky: LOOK.folder, slate: LOOK.soft };

let counter = 0;
const useUid = () => {
  const r = useRef(0);
  if (!r.current) r.current = ++counter;
  return `i3${r.current}`;
};

/** A soft, glossy "3D" app tile: a rounded square with light from the top, a gentle shade at the bottom and a white symbol. */
export function Icon3D({ icon, tone = "accent", size = 40 }: { icon: Glyph; tone?: Tone; size?: number }) {
  const id = useUid();
  const color = TONE[tone];
  return (
    <View style={[LIFT, { backgroundColor: color, borderRadius: size * 0.3, height: size, width: size }]}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={LOOK.ink} stopOpacity="0" />
            <Stop offset="1" stopColor={LOOK.ink} stopOpacity="0.38" />
          </LinearGradient>
          <LinearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={LOOK.card} stopOpacity="0.55" />
            <Stop offset="1" stopColor={LOOK.card} stopOpacity="0.02" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" rx="30" fill={`url(#${id}s)`} />
        <Path d="M4 40 C4 14 20 4 34 4 H66 C80 4 96 14 96 40 C70 52 30 52 4 40 Z" fill={`url(#${id}g)`} />
        <Rect x="0.5" y="0.5" width="99" height="99" rx="30" fill="none" stroke={LOOK.card} strokeOpacity="0.3" strokeWidth="1" />
      </Svg>
      <View style={styles.center}>
        <MaterialIcons name={icon} size={Math.round(size * 0.52)} color={LOOK.card} />
      </View>
    </View>
  );
}

/** A glossy folder with a tab, drawn in layers so it looks solid. */
export function Folder3D({ size = 40 }: { size?: number }) {
  const id = useUid();
  return (
    <View style={{ height: size, width: size }}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={LOOK.accent} stopOpacity="1" />
            <Stop offset="1" stopColor={LOOK.accent} stopOpacity="1" />
          </LinearGradient>
          <LinearGradient id={`${id}l`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={LOOK.card} stopOpacity="0.5" />
            <Stop offset="1" stopColor={LOOK.card} stopOpacity="0" />
          </LinearGradient>
          <LinearGradient id={`${id}d`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={LOOK.ink} stopOpacity="0" />
            <Stop offset="1" stopColor={LOOK.ink} stopOpacity="0.35" />
          </LinearGradient>
        </Defs>
        <Path d="M8 24 C8 17 12 14 18 14 H38 L46 22 H82 C88 22 92 26 92 32 V78 C92 84 88 88 82 88 H18 C12 88 8 84 8 78 Z" fill={LOOK.accent} />
        <Path d="M8 24 C8 17 12 14 18 14 H38 L46 22 H82 C88 22 92 26 92 32 V78 C92 84 88 88 82 88 H18 C12 88 8 84 8 78 Z" fill={`url(#${id}d)`} />
        <Rect x="8" y="34" width="84" height="54" rx="9" fill={LOOK.accent} />
        <Rect x="8" y="34" width="84" height="54" rx="9" fill={`url(#${id}l)`} />
        <Rect x="8" y="34" width="84" height="54" rx="9" fill="none" stroke={LOOK.card} strokeOpacity="0.3" strokeWidth="1" />
      </Svg>
    </View>
  );
}

const FILE_TONE: Record<Kind, Tone> = { folder: "accent", image: "green", video: "slate", audio: "sky", pdf: "accent", doc: "blue", sheet: "green", text: "slate", archive: "blue", apk: "green", other: "slate" };

/** The picture for a file or folder in lists and cards. */
export function FileIcon3D({ kind, size = 40 }: { kind: Kind; size?: number }) {
  if (kind === "folder") return <Folder3D size={size} />;
  return <Icon3D icon={(ICONS[kind] ?? "insert-drive-file") as Glyph} tone={FILE_TONE[kind]} size={size} />;
}

const MENU_TONES: Tone[] = ["accent", "blue", "green", "sky", "slate"];
export const menuTone = (index: number): Tone => MENU_TONES[index % MENU_TONES.length];

const styles = StyleSheet.create({ center: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center" } });
