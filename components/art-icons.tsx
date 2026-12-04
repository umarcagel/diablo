import { MaterialIcons } from "@expo/vector-icons";
import { useRef, type ReactNode } from "react";
import { View } from "react-native";
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop, Text as SvgText } from "react-native-svg";

import { ART, LOOK } from "@/constants/look";
import type { Kind } from "@/shared/files";

/** Flat, softly shaded little illustrations (48 x 48), drawn in code so they add no image files to the app. */

type Glyph = keyof typeof MaterialIcons.glyphMap;
export type ArtName = "diablo" | "files" | "search" | "notes" | "tasks" | "chats" | "browser" | "alarms" | "phone" | "bell" | "backup" | "audio" | "video" | "text" | "doc" | "image" | "sheet" | "archive" | "apk" | "other";

let counter = 0;
const useUid = () => {
  const r = useRef(0);
  if (!r.current) r.current = ++counter;
  return `ar${r.current}`;
};

const SPARK = (x: number, y: number, r: number) => `M${x} ${y - r} Q${x + r * 0.15} ${y - r * 0.15} ${x + r} ${y} Q${x + r * 0.15} ${y + r * 0.15} ${x} ${y + r} Q${x - r * 0.15} ${y + r * 0.15} ${x - r} ${y} Q${x - r * 0.15} ${y - r * 0.15} ${x} ${y - r} Z`;

const PAGE = "M14 4 H28 L38 14 V41 Q38 44 35 44 H13 Q10 44 10 41 V7 Q10 4 13 4 Z";
const FOLD = "M28 4 V11 Q28 14 31 14 H38 Z";

function Grad({ id, from, to }: { id: string; from: string; to: string }) {
  return (
    <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <Stop offset="0" stopColor={from} />
      <Stop offset="1" stopColor={to} />
    </LinearGradient>
  );
}

function Page({ id, from, to, children }: { id: string; from: string; to: string; children?: ReactNode }) {
  return (
    <>
      <Defs>
        <Grad id={id} from={from} to={to} />
      </Defs>
      <Path d={PAGE} fill={`url(#${id})`} />
      <Path d={FOLD} fill={ART.white} fillOpacity={0.3} />
      {children}
    </>
  );
}

const Lines = ({ ys, x2 = 32 }: { ys: number[]; x2?: number }) => (
  <>
    {ys.map((y, i) => (
      <Path key={y} d={`M16 ${y} H${i === ys.length - 1 ? x2 - 6 : x2}`} stroke={ART.white} strokeOpacity={0.9} strokeWidth={2.4} strokeLinecap="round" />
    ))}
  </>
);

function Art({ name, id }: { name: ArtName; id: string }) {
  switch (name) {
    case "diablo":
      return (
        <>
          <Defs>
            <Grad id={`${id}a`} from={ART.crimsonLight} to={ART.charcoal} />
          </Defs>
          <Path d="M9 26 C9 12 22 6 33 9 C42 12 44 24 37 33 C31 41 18 43 12 36 C8 32 9 27 12 24" stroke={`url(#${id}a)`} strokeWidth={4} strokeLinecap="round" fill="none" />
          <Path d="M13 33 C18 26 28 28 31 22 C33 17 29 13 24 15" stroke={ART.charcoal} strokeWidth={2.5} strokeLinecap="round" fill="none" opacity={0.85} />
          <Path d={SPARK(24, 24, 7)} fill={ART.gold} />
        </>
      );
    case "files":
      return (
        <>
          <Defs>
            <Grad id={`${id}a`} from={ART.crimsonLight} to={ART.crimson} />
          </Defs>
          <Path d="M5 12 Q5 8 9 8 H18 L23 13 H39 Q43 13 43 17 V37 Q43 41 39 41 H9 Q5 41 5 37 Z" fill={ART.crimson} />
          <Path d="M5 21 Q5 18 8 18 H40 Q43 18 43 21 V37 Q43 41 39 41 H9 Q5 41 5 37 Z" fill={`url(#${id}a)`} />
          <Path d="M5 21 Q5 18 8 18 H40 Q43 18 43 21" stroke={ART.white} strokeOpacity={0.35} strokeWidth={1.5} fill="none" />
          <Circle cx={24} cy={29.5} r={1.8} fill={ART.gold} />
        </>
      );
    case "search":
      return (
        <>
          <Circle cx={20} cy={20} r={13} fill={ART.white} fillOpacity={0.5} stroke={ART.charcoal} strokeWidth={2.8} />
          <Path d="M30 30 L41 41" stroke={ART.charcoalLight} strokeWidth={4.5} strokeLinecap="round" />
          <Path d="M17 28 A11 11 0 0 1 11 21" stroke={ART.silver} strokeWidth={1.6} strokeLinecap="round" fill="none" />
          <Path d={SPARK(20, 20, 7)} fill={ART.charcoal} />
          <Path d={SPARK(33, 9, 4)} fill={ART.gold} />
        </>
      );
    case "notes":
      return (
        <Page id={`${id}a`} from={ART.forestLight} to={ART.forest}>
          <Lines ys={[22, 29, 36]} />
        </Page>
      );
    case "tasks":
      return (
        <>
          <Defs>
            <Grad id={`${id}a`} from={ART.steelLight} to={ART.steel} />
          </Defs>
          <Rect x={5} y={5} width={38} height={38} rx={7} fill={`url(#${id}a)`} />
          <Path d="M11 16 L14 19 L19 13" stroke={ART.white} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Path d="M24 16 H36" stroke={ART.white} strokeOpacity={0.85} strokeWidth={2.4} strokeLinecap="round" />
          <Path d="M11 30 L14 33 L19 27" stroke={ART.white} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Path d="M24 30 H36" stroke={ART.white} strokeOpacity={0.85} strokeWidth={2.4} strokeLinecap="round" />
        </>
      );
    case "chats":
      return (
        <>
          <Path d="M24 6 H38 Q44 6 44 12 V21 Q44 27 38 27 H37 V33 L31 27 H30" fill={ART.charcoalLight} />
          <Path d="M10 14 H28 Q34 14 34 20 V28 Q34 34 28 34 H21 L13 41 V34 H10 Q4 34 4 28 V20 Q4 14 10 14 Z" fill={ART.charcoal} stroke={ART.white} strokeWidth={1.6} />
          <SvgText x={19} y={29} fontSize={9} fontWeight="bold" fill={ART.silver} textAnchor="middle">
            • AI •
          </SvgText>
        </>
      );
    case "browser":
      return (
        <G stroke={ART.steel} strokeWidth={1.8} fill="none">
          <Circle cx={24} cy={24} r={18} />
          <Ellipse cx={24} cy={24} rx={18} ry={7} />
          <Ellipse cx={24} cy={24} rx={18} ry={7} rotation={60} origin="24, 24" stroke={ART.steelLight} />
          <Ellipse cx={24} cy={24} rx={18} ry={7} rotation={120} origin="24, 24" stroke={ART.charcoalLight} />
          <Circle cx={24} cy={24} r={2.5} fill={ART.gold} stroke="none" />
        </G>
      );
    case "alarms":
      return (
        <>
          <Defs>
            <Grad id={`${id}a`} from={ART.forestLight} to={ART.forest} />
          </Defs>
          <Circle cx={22} cy={27} r={16} fill={`url(#${id}a)`} />
          <Circle cx={22} cy={27} r={12.5} fill="none" stroke={ART.white} strokeOpacity={0.35} strokeWidth={1.2} />
          <Path d="M22 27 V18 M22 27 L28 31" stroke={ART.white} strokeWidth={2.6} strokeLinecap="round" />
          <Circle cx={22} cy={27} r={1.6} fill={ART.gold} />
          <Path d="M36 7 Q42 9 44 16 M33 11 Q38 12 40 17" stroke={ART.forestLight} strokeWidth={2.2} strokeLinecap="round" fill="none" />
          <Path d="M8 11 L13 7" stroke={ART.forest} strokeWidth={3} strokeLinecap="round" />
        </>
      );
    case "phone":
      return (
        <>
          <Defs>
            <Grad id={`${id}a`} from={ART.steelLight} to={ART.steel} />
          </Defs>
          <Path d="M10 4 H24 L32 12 V36 Q32 39 29 39 H10 Q7 39 7 36 V7 Q7 4 10 4 Z" fill={`url(#${id}a)`} />
          <Path d="M24 4 V10 Q24 12 26 12 H32 Z" fill={ART.white} fillOpacity={0.3} />
          <Path d="M12 20 H26 M12 26 H22 M12 32 H18" stroke={ART.white} strokeOpacity={0.9} strokeWidth={2.2} strokeLinecap="round" />
          <Rect x={27} y={22} width={15} height={24} rx={3.5} fill={ART.charcoal} stroke={ART.white} strokeWidth={1.6} />
          <Rect x={29.5} y={26} width={10} height={14} rx={1.5} fill={ART.steelLight} />
          <Path d="M33 43.5 H37" stroke={ART.silver} strokeWidth={1.4} strokeLinecap="round" />
        </>
      );
    case "bell":
      return (
        <>
          <Defs>
            <Grad id={`${id}a`} from={ART.charcoalLight} to={ART.charcoal} />
          </Defs>
          <Path d="M24 9 C16 9 13 16 13 22 C13 29 11 31 9 34 H39 C37 31 35 29 35 22 C35 16 32 9 24 9 Z" fill={`url(#${id}a)`} />
          <Path d="M20 37 Q24 43 28 37 Z" fill={ART.charcoal} />
          <Rect x={22.5} y={5.5} width={3} height={5} rx={1.5} fill={ART.charcoal} />
          <Path d="M7 18 Q4 24 7 30 M41 18 Q44 24 41 30" stroke={ART.charcoalLight} strokeWidth={2.2} strokeLinecap="round" fill="none" />
          <Path d="M3 14 Q-1 24 3 34 M45 14 Q49 24 45 34" stroke={ART.silver} strokeWidth={1.6} strokeLinecap="round" fill="none" />
          <Path d={SPARK(38, 10, 5)} fill={ART.gold} />
        </>
      );
    case "backup":
      return (
        <>
          <Defs>
            <Grad id={`${id}a`} from={ART.crimsonLight} to={ART.crimson} />
          </Defs>
          <Path d="M14 38 C7 38 4 33 5 28 C6 23 11 21 14 22 C15 14 22 10 29 13 C34 15 36 19 36 23 C42 23 44 31 40 35 C38 37 36 38 34 38 Z" fill={`url(#${id}a)`} />
          <Circle cx={34} cy={34} r={10} fill={ART.charcoal} stroke={ART.white} strokeWidth={1.8} />
          <Path d="M29 33 A5 5 0 0 1 38 30.5 M39 35 A5 5 0 0 1 30 37.5" stroke={ART.white} strokeWidth={1.8} strokeLinecap="round" fill="none" />
          <Path d="M38.5 27.5 V31 H35" stroke={ART.white} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </>
      );
    case "audio":
      return (
        <Page id={`${id}a`} from={ART.steelLight} to={ART.steel}>
          <Path d="M15 24 V28 M19 20 V32 M23 16 V36 M27 21 V31 M31 24 V28" stroke={ART.white} strokeWidth={2.2} strokeLinecap="round" />
          <Circle cx={21} cy={38} r={2} fill={ART.white} />
          <Path d="M23 38 V33" stroke={ART.white} strokeWidth={1.6} strokeLinecap="round" />
        </Page>
      );
    case "video":
      return (
        <Page id={`${id}a`} from={ART.charcoalLight} to={ART.charcoal}>
          {[10, 17, 24, 31, 38].map((y) => (
            <Rect key={y} x={12.5} y={y} width={3} height={3.4} rx={0.8} fill={ART.white} fillOpacity={0.55} />
          ))}
          <Path d="M21 20 L32 27 L21 34 Z" fill={ART.white} />
        </Page>
      );
    case "text":
      return (
        <Page id={`${id}a`} from={ART.crimsonLight} to={ART.crimson}>
          <Lines ys={[20, 26, 32, 38]} />
        </Page>
      );
    case "doc":
      return (
        <Page id={`${id}a`} from={ART.steelLight} to={ART.steel}>
          <Lines ys={[22, 29, 36]} />
        </Page>
      );
    case "image":
      return (
        <Page id={`${id}a`} from={ART.forestLight} to={ART.forest}>
          <Circle cx={30} cy={24} r={3} fill={ART.gold} />
          <Path d="M13 38 L21 27 L27 34 L30 31 L36 38 Z" fill={ART.white} fillOpacity={0.9} />
        </Page>
      );
    case "sheet":
      return (
        <Page id={`${id}a`} from={ART.forestLight} to={ART.forest}>
          <Rect x={15} y={21} width={18} height={16} rx={2} fill="none" stroke={ART.white} strokeWidth={1.8} />
          <Path d="M15 27 H33 M15 32 H33 M24 21 V37" stroke={ART.white} strokeWidth={1.6} />
        </Page>
      );
    case "archive":
      return (
        <Page id={`${id}a`} from={ART.charcoalLight} to={ART.charcoal}>
          <Path d="M24 10 V34" stroke={ART.white} strokeOpacity={0.5} strokeWidth={2} strokeDasharray="3 3" />
          <Rect x={20.5} y={32} width={7} height={8} rx={2} fill={ART.gold} />
        </Page>
      );
    case "apk":
      return (
        <Page id={`${id}a`} from={ART.forestLight} to={ART.forest}>
          <Path d="M24 20 V32 M18 27 L24 33 L30 27" stroke={ART.white} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Path d="M16 38 H32" stroke={ART.white} strokeWidth={2.4} strokeLinecap="round" />
        </Page>
      );
    default:
      return <Page id={`${id}a`} from={ART.charcoalLight} to={ART.charcoal} />;
  }
}

/** One drawn icon, scaled to `size`. */
export function ArtIcon({ name, size = 40 }: { name: ArtName; size?: number }) {
  const id = useUid();
  return (
    <View style={{ height: size, width: size }}>
      <Svg width={size} height={size} viewBox="0 0 48 48">
        <Art name={name} id={id} />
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
