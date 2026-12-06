import { MaterialIcons } from "@expo/vector-icons";
import type { ReactNode } from "react";
import { View } from "react-native";
import Svg, { Circle, Ellipse, G, Path, Rect } from "react-native-svg";

import { ART, LOOK } from "@/constants/look";
import type { Kind } from "@/shared/files";

/** Thin-line little illustrations (48 x 48), drawn in code so they add no image files to the app. */

type Glyph = keyof typeof MaterialIcons.glyphMap;
export type ArtName = "diablo" | "files" | "search" | "notes" | "tasks" | "chats" | "browser" | "alarms" | "phone" | "bell" | "backup" | "audio" | "video" | "text" | "doc" | "image" | "sheet" | "archive" | "apk" | "other";

const SPARK = (x: number, y: number, r: number) => `M${x} ${y - r} Q${x + r * 0.15} ${y - r * 0.15} ${x + r} ${y} Q${x + r * 0.15} ${y + r * 0.15} ${x} ${y + r} Q${x - r * 0.15} ${y + r * 0.15} ${x - r} ${y} Q${x - r * 0.15} ${y - r * 0.15} ${x} ${y - r} Z`;

const INK = ART.charcoal;
const RED = ART.crimsonLight;
const SW = 2.2;
const line = { stroke: INK, strokeWidth: SW, strokeLinecap: "round", strokeLinejoin: "round", fill: "none" } as const;
const PAGE = "M14 5 H28 L38 15 V40 Q38 43 35 43 H13 Q10 43 10 40 V8 Q10 5 13 5 Z";
const FOLD = "M28 5 V12 Q28 15 31 15 H38";

/** A page outline with a folded corner; children are the marks inside it. */
function Page({ children }: { children?: ReactNode }) {
  return (
    <G {...line}>
      <Path d={PAGE} />
      <Path d={FOLD} />
      {children}
    </G>
  );
}
const Dot = ({ x, y, r = 2 }: { x: number; y: number; r?: number }) => <Circle cx={x} cy={y} r={r} fill={RED} stroke="none" />;
const Bars = ({ ys }: { ys: number[] }) => (
  <>
    {ys.map((y, i) => (
      <Path key={y} d={`M16 ${y} H${i === ys.length - 1 ? 26 : 32}`} />
    ))}
  </>
);

/** Thin charcoal outlines with one small crimson accent, drawn in code (no image files). */
function Art({ name }: { name: ArtName }) {
  switch (name) {
    case "diablo":
      return (
        <G {...line} strokeWidth={1.8}>
          <Path d="M8 8 L8 40 L22 40 C36 40 42 32 42 24 C42 14 34 8 22 8 Z" />
          <Path d="M8 8 L30 30 M8 40 L30 18 M22 8 L22 40" />
          <Circle cx={22} cy={24} r={3.2} fill={RED} stroke="none" />
        </G>
      );
    case "files":
      return (
        <G {...line}>
          <Path d="M6 13 Q6 9 10 9 H19 L24 14 H38 Q42 14 42 18 V36 Q42 40 38 40 H10 Q6 40 6 36 Z" />
          <Path d="M6 20 H42" />
          <Dot x={24} y={30} />
        </G>
      );
    case "search":
      return (
        <G {...line}>
          <Circle cx={21} cy={21} r={13} />
          <Path d="M31 31 L41 41" />
          <Path d={SPARK(21, 21, 6)} fill={RED} stroke="none" />
        </G>
      );
    case "notes":
      return (
        <Page>
          <Bars ys={[23, 29, 35]} />
        </Page>
      );
    case "tasks":
      return (
        <G {...line}>
          <Rect x={7} y={6} width={34} height={36} rx={5} />
          <Path d="M13 17 L16 20 L21 14 M13 31 L16 34 L21 28" />
          <Path d="M26 17 H35 M26 31 H35" />
        </G>
      );
    case "chats":
      return (
        <G {...line}>
          <Path d="M22 8 H38 Q43 8 43 13 V22 Q43 27 38 27 H36 V33 L30 27 H27" />
          <Path d="M10 14 H26 Q32 14 32 20 V28 Q32 34 26 34 H19 L12 40 V34 H10 Q5 34 5 29 V19 Q5 14 10 14 Z" />
          <Dot x={13} y={24} r={1.6} />
          <Dot x={24} y={24} r={1.6} />
        </G>
      );
    case "browser":
      return (
        <G {...line} strokeWidth={1.9}>
          <Circle cx={24} cy={24} r={17} />
          <Ellipse cx={24} cy={24} rx={17} ry={7} />
          <Ellipse cx={24} cy={24} rx={17} ry={7} rotation={60} origin="24, 24" />
          <Ellipse cx={24} cy={24} rx={17} ry={7} rotation={120} origin="24, 24" />
          <Circle cx={24} cy={24} r={2.6} fill={RED} stroke="none" />
        </G>
      );
    case "alarms":
      return (
        <G {...line}>
          <Circle cx={24} cy={26} r={15} />
          <Path d="M24 17 V26 L30 30" />
          <Path d="M8 12 L14 7 M40 12 L34 7" />
          <Dot x={24} y={26} r={1.8} />
        </G>
      );
    case "phone":
      return (
        <G {...line}>
          <Path d="M10 5 H24 L32 13 V38 Q32 41 29 41 H10 Q7 41 7 38 V8 Q7 5 10 5 Z" />
          <Path d="M24 5 V11 Q24 13 26 13 H32" />
          <Path d="M12 21 H25 M12 27 H22" />
          <Rect x={27} y={24} width={14} height={21} rx={3} fill={ART.white} />
          <Dot x={34} y={40} r={1.5} />
        </G>
      );
    case "bell":
      return (
        <G {...line}>
          <Path d="M24 9 C16 9 13 16 13 22 C13 29 11 31 9 34 H39 C37 31 35 29 35 22 C35 16 32 9 24 9 Z" />
          <Path d="M20 38 Q24 43 28 38" />
          <Path d="M24 5 V9" />
          <Path d={SPARK(38, 9, 5)} fill={RED} stroke="none" />
        </G>
      );
    case "backup":
      return (
        <G {...line}>
          <Path d="M14 38 C7 38 4 33 5 28 C6 23 11 21 14 22 C15 14 22 10 29 13 C34 15 36 19 36 23 C41 23 43 29 41 33" />
          <Circle cx={33} cy={35} r={9} fill={ART.white} />
          <Path d="M28 34 A5 5 0 0 1 37 31.5 M38 36 A5 5 0 0 1 29 38.5" stroke={RED} />
        </G>
      );
    case "audio":
      return (
        <Page>
          <Path d="M15 25 V29 M19 21 V33 M23 17 V37 M27 22 V32 M31 25 V29" />
          <Dot x={21} y={39.5} r={1.6} />
        </Page>
      );
    case "video":
      return (
        <Page>
          <Path d="M20 21 L32 28 L20 35 Z" />
          <Dot x={14} y={14} r={1.6} />
        </Page>
      );
    case "text":
      return (
        <Page>
          <Bars ys={[21, 27, 33, 39]} />
        </Page>
      );
    case "doc":
      return (
        <Page>
          <Bars ys={[23, 29, 35]} />
          <Dot x={32} y={35} r={1.6} />
        </Page>
      );
    case "image":
      return (
        <Page>
          <Path d="M13 38 L21 28 L27 34 L30 31 L36 38 Z" />
          <Circle cx={30} cy={23} r={2.6} fill={RED} stroke="none" />
        </Page>
      );
    case "sheet":
      return (
        <Page>
          <Rect x={15} y={22} width={18} height={15} rx={2} />
          <Path d="M15 27 H33 M15 32 H33 M24 22 V37" />
        </Page>
      );
    case "archive":
      return (
        <Page>
          <Path d="M24 9 V28" strokeDasharray="3 3" />
          <Rect x={20} y={30} width={8} height={9} rx={2} />
          <Dot x={24} y={35} r={1.5} />
        </Page>
      );
    case "apk":
      return (
        <Page>
          <Path d="M24 21 V33 M18 28 L24 34 L30 28" />
          <Path d="M16 39 H32" />
        </Page>
      );
    default:
      return <Page />;
  }
}

/** One drawn icon, scaled to `size`. */
export function ArtIcon({ name, size = 40 }: { name: ArtName; size?: number }) {
  return (
    <View style={{ height: size, width: size }}>
      <Svg width={size} height={size} viewBox="0 0 48 48">
        <Art name={name} />
      </Svg>
    </View>
  );
}

const MENU_ART: Partial<Record<string, ArtName>> = {
  chats: "chats",
  search: "search",
  notes: "notes",
  files: "files",
  inbox: "tasks",
  browser: "browser",
  google: "backup",
  alarms: "alarms",
  devnotes: "phone",
  activity: "bell",
  about: "diablo",
  voice: "audio",
  data: "backup",
};

/** The picture for a menu entry: a drawn icon where there is one, otherwise the plain symbol in a quiet colour. */
export function MenuIcon({ id, icon, size = 40 }: { id: string; icon: Glyph; size?: number }) {
  const art = MENU_ART[id];
  if (art) return <ArtIcon name={art} size={size} />;
  return (
    <View style={{ alignItems: "center", height: size, justifyContent: "center", width: size }}>
      <MaterialIcons name={icon} size={Math.round(size * 0.72)} color={LOOK.folderDark} />
    </View>
  );
}

const FILE_ART: Record<Kind, ArtName> = { folder: "files", image: "image", video: "video", audio: "audio", pdf: "text", doc: "doc", sheet: "sheet", text: "text", archive: "archive", apk: "apk", other: "other" };

/** The picture for a file or folder in lists and cards. */
export function FileIcon({ kind, size = 40 }: { kind: Kind; size?: number }) {
  return <ArtIcon name={FILE_ART[kind] ?? "other"} size={size} />;
}
