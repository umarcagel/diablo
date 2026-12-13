import { loadSnooze } from "@/lib/alarm-style";
import { MaterialIcons } from "@expo/vector-icons";
import { useKeepAwake } from "expo-keep-awake";
import * as Speech from "expo-speech";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, Vibration, View } from "react-native";

import { nextAlarmLine } from "@/lib/alarm-ai";
import { nativeSttAvailable, startNativeStt, type NativeSession } from "@/lib/native-stt";
import type { DiabloSettings } from "@/lib/settings";
import { describeAlarm, formatTime, parseAlarmCommand, type AlarmItem } from "@/shared/alarms";

type Props = {
  alarm: AlarmItem;
  settings: DiabloSettings;
  onDismiss: () => void;
  onSnooze: (minutes: number) => void;
};

const GAP_AFTER_SPEECH_MS = 9000;

export function AlarmScreen({ alarm, settings, onDismiss, onSnooze }: Props) {
  useKeepAwake();
  const [line, setLine] = useState("Waking up…");
  const [snoozeMin, setSnoozeMin] = useState(10);
  useEffect(() => void loadSnooze().then((r) => setSnoozeMin(r.minutes)), []);
  const [heard, setHeard] = useState("");
  const [listening, setListening] = useState(false);
  const alive = useRef(true);
  const ring = useRef(0);
  const session = useRef<NativeSession | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const now = new Date();

  const stopAll = () => {
    alive.current = false;
    if (timer.current) clearTimeout(timer.current);
    session.current?.abort();
    session.current = null;
    Speech.stop();
    Vibration.cancel();
  };

  const handle = (text: string) => {
    const cmd = parseAlarmCommand(text);
    setHeard(text);
    if (cmd.kind === "dismiss") {
      stopAll();
      onDismiss();
    } else if (cmd.kind === "snooze") {
      stopAll();
      onSnooze(cmd.minutes);
    } else {
      Speech.speak("Say I'm up to stop me, or say snooze ten minutes.", { language: "en-US" });
    }
  };

  const listenOnce = async () => {
    if (!alive.current || session.current || !nativeSttAvailable()) return;
    try {
      setListening(true);
      const s = await startNativeStt({
        onPartial: () => undefined,
        onFinal: (t) => {
          session.current = null;
          setListening(false);
          if (alive.current) handle(t);
        },
        onError: () => {
          session.current = null;
          setListening(false);
        },
      });
      session.current = s;
      if (!s) setListening(false);
    } catch {
      setListening(false);
    }
  };

  const ringOnce = async () => {
    if (!alive.current) return;
    const { text } = await nextAlarmLine(alarm, ring.current, settings);
    if (!alive.current) return;
    setLine(text);
    ring.current += 1;
    const next = () => {
      if (!alive.current) return;
      void listenOnce();
      timer.current = setTimeout(() => {
        session.current?.abort();
        session.current = null;
        setListening(false);
        void ringOnce();
      }, GAP_AFTER_SPEECH_MS);
    };
    Speech.speak(text, { language: "en-US", onDone: next, onStopped: () => undefined, onError: next });
  };

  useEffect(() => {
    Vibration.vibrate([0, 220, 4780], true); // one soft pulse every 5 seconds
    void ringOnce();
    return () => stopAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const micPress = () => {
    if (listening) {
      session.current?.stop();
    } else {
      Speech.stop();
      void listenOnce();
    }
  };

  return (
    <View style={styles.root}>
      <Text style={styles.eyebrow}>DIABLO ALARM</Text>
      <Text style={styles.time}>{formatTime(now.getHours(), now.getMinutes())}</Text>
      <Text style={styles.meta}>{alarm.label ?? describeAlarm(alarm)}</Text>

      <View style={styles.card}>
        <Text style={styles.line}>{line}</Text>
        {heard ? <Text style={styles.heard}>You said: “{heard}”</Text> : null}
      </View>

      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Talk to the alarm" onPress={micPress} style={[styles.mic, listening && styles.micOn]}>
        <MaterialIcons name={listening ? "hearing" : "mic"} size={30} color={listening ? "#FFFFFF" : "#A31621"} />
      </Pressable>
      <Text style={styles.hint}>{listening ? "Listening… say “I'm up” or “snooze 10 minutes”" : "Tap the mic, or use the buttons"}</Text>

      <View style={styles.buttons}>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel={`Snooze ${snoozeMin} minutes`} onPress={() => { stopAll(); onSnooze(snoozeMin); }} style={[styles.btn, styles.snooze]}>
          <Text style={[styles.btnText, { color: "#A31621" }]}>{`Snooze ${snoozeMin} min`}</Text>
        </Pressable>
        <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="I'm up, stop the alarm" onPress={() => { stopAll(); onDismiss(); }} style={[styles.btn, styles.up]}>
          <Text style={styles.btnText}>I'm up</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFillObject, alignItems: "center", backgroundColor: "#F9F8F5", justifyContent: "center", padding: 24 },
  eyebrow: { color: "#A31621", fontSize: 13, fontWeight: "700", letterSpacing: 3 },
  time: { color: "#1F1D1B", fontSize: 64, fontWeight: "700", marginTop: 8 },
  meta: { color: "#A31621", fontSize: 16, marginTop: 4 },
  card: { backgroundColor: "#FFFFFF", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, marginTop: 28, minHeight: 130, padding: 20, width: "100%" },
  line: { color: "#1F1D1B", fontSize: 19, lineHeight: 28 },
  heard: { color: "#77736D", fontSize: 13, marginTop: 12 },
  mic: { alignItems: "center", backgroundColor: "#E7E4DE", borderRadius: 999, height: 64, justifyContent: "center", marginTop: 28, width: 64 },
  micOn: { backgroundColor: "#A31621" },
  hint: { color: "#77736D", fontSize: 13, marginTop: 10, textAlign: "center" },
  buttons: { flexDirection: "row", gap: 12, marginTop: 28, width: "100%" },
  btn: { alignItems: "center", borderRadius: 16, flex: 1, paddingVertical: 16 },
  snooze: { backgroundColor: "#F0EEE9" },
  up: { backgroundColor: "#A31621" },
  btnText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
});
