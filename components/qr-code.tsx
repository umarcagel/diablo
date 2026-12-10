import { useMemo } from "react";
import { View } from "react-native";
import Svg, { Rect } from "react-native-svg";

import { LOOK } from "@/constants/look";
import { qrMatrix } from "@/shared/qr";

/** A QR code drawn on white (so any scanner can read it), with a quiet border. */
export function QrCode({ text, size = 220 }: { text: string; size?: number }) {
  const cells = useMemo(() => {
    try {
      return qrMatrix(text);
    } catch {
      return [];
    }
  }, [text]);
  const n = cells.length + 2;
  return (
    <View style={{ alignSelf: "center", backgroundColor: LOOK.card, borderRadius: 12, padding: 8 }}>
      <Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`}>
        <Rect x={0} y={0} width={n} height={n} fill={LOOK.card} />
        {cells.flatMap((row, y) => row.map((on, x) => (on ? <Rect key={`${x}-${y}`} x={x + 1} y={y + 1} width={1.02} height={1.02} fill={LOOK.ink} /> : null)))}
      </Svg>
    </View>
  );
}
