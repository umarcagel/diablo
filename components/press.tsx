import * as Haptics from "expo-haptics";
import { useRef } from "react";
import { Animated, Pressable, type PressableProps } from "react-native";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, "style"> & { style?: unknown; tick?: boolean; flat?: boolean };

/** A Pressable that gives a small, quick press effect (it shrinks a touch), and optionally a light tick. Drop-in: import { Press as Pressable }. */
export function Press(props: Props) {
  // `flat` is for rows and tiles in long lists: no press animation at all, so a finger landing to scroll does not start hundreds of springs.
  return props.flat ? <FlatPress {...props} /> : <AnimatedPress {...props} />;
}

function FlatPress({ style, tick, flat: _flat, onPress, ...rest }: Props) {
  return (
    <Pressable
      {...rest}
      onPress={(e) => {
        if (tick) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        onPress?.(e);
      }}
      style={({ pressed }) => [style as never, pressed ? { opacity: 0.7 } : null]}
    />
  );
}

function AnimatedPress({ style, tick, flat: _flat, onPressIn, onPressOut, onPress, disabled, ...rest }: Props) {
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
