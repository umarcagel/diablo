import { StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { LOOK } from "@/constants/look";

/** A very soft light glow at the top of a page, so it does not look flat. It sits behind everything and ignores touches. */
export function ScreenFade() {
  return (
    <View pointerEvents="none" style={styles.wrap}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={LOOK.card} stopOpacity="0.95" />
            <Stop offset="1" stopColor={LOOK.card} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#fade)" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { height: 180, left: 0, position: "absolute", right: 0, top: 0 } });
