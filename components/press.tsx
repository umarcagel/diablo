import * as Haptics from "expo-haptics";
import { useRef } from "react";
import { Animated, Pressable, type PressableProps } from "react-native";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, "style"> & { style?: unknown; tick?: boolean };

/** A Pressable that gives a small, quick press effect (it shrinks a touch), and optionally a light tick. Drop-in: import { Press as Pressable }. */
export function Press({ style, tick, onPressIn, onPressOut, onPress, disabled, ...rest }: Props) {
  const still = typeof rest.accessibilityLabel === "string" && /^(Close|Dismiss)/.test(rest.accessibilityLabel); // backdrops do not shrink
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v: number) => Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 60, bounciness: 0 }).start();
  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={(e) => {
        if (!disabled && !still) to(0.96);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        to(1);
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (tick) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        onPress?.(e);
      }}
      style={[style as never, { transform: [{ scale }] }]}
    />
  );
}
