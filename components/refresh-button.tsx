import { MaterialIcons } from "@expo/vector-icons";
import { useRef } from "react";
import { Animated, Easing, Pressable, StyleSheet } from "react-native";

/** The small refresh icon for screen headers: no words, one tap reads the screen again. It turns once while it works. */
export function RefreshButton({ onPress, label = "Refresh" }: { onPress: () => unknown; label?: string }) {
  const turn = useRef(new Animated.Value(0)).current;
  const go = () => {
    turn.setValue(0);
    Animated.timing(turn, { toValue: 1, duration: 600, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    void Promise.resolve(onPress()).catch(() => undefined);
  };
  return (
    <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={label} onPress={go} style={styles.btn}>
      <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }}>
        <MaterialIcons name="refresh" size={22} color="#1F1D1B" />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { alignItems: "center", height: 44, justifyContent: "center", width: 44 },
});
