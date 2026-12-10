import { MaterialIcons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useEffect, useRef } from "react";
import { BackHandler, Pressable, StyleSheet, Text, View } from "react-native";

import { LOOK } from "@/constants/look";
import { SCREEN_PANEL } from "@/constants/screen";

/** A full-screen camera that reads one QR code, hands the text over and stays quiet about anything else. */
export function QrScanner({ title, onText, onClose }: { title: string; onText: (text: string) => void; onClose: () => void }) {
  const [permission, ask] = useCameraPermissions();
  const done = useRef(false);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);
  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) void ask();
  }, [permission, ask]);

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.back}>
          <MaterialIcons name="arrow-back" size={26} color={LOOK.accent} />
        </Pressable>
        <Text numberOfLines={1} style={styles.title}>{title}</Text>
      </View>
      {permission?.granted ? (
        <View style={styles.cam}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={({ data }) => {
              if (done.current) return;
              done.current = true;
              onText(String(data));
              setTimeout(() => {
                done.current = false;
              }, 2500);
            }}
          />
          <View pointerEvents="none" style={styles.frame} />
        </View>
      ) : (
        <Text style={styles.msg}>{permission ? "Diablo needs the camera to scan. Allow it in the phone's settings for Diablo, then come back." : "Opening the camera…"}</Text>
      )}
      <Text style={styles.hint}>Point the camera at the QR code.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...SCREEN_PANEL, backgroundColor: LOOK.bg },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  back: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  title: { color: LOOK.ink, flex: 1, fontFamily: LOOK.serif, fontSize: 22 },
  cam: { borderRadius: 16, flex: 1, marginBottom: 12, overflow: "hidden" },
  frame: { alignSelf: "center", borderColor: LOOK.card, borderRadius: 16, borderWidth: 3, height: 240, position: "absolute", top: "28%", width: 240 },
  msg: { color: LOOK.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 8, paddingTop: 24, textAlign: "center" },
  hint: { color: LOOK.muted, fontSize: 13, paddingBottom: 12, textAlign: "center" },
});
