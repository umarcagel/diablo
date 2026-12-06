import { ScreenFade } from "@/components/screen-fade";
import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { LOOK } from "@/constants/look";
import { SCREEN_PANEL } from "@/constants/screen";
import { ingestScoutFindings, openBatterySettings, scoutAvailable, scoutConfigure, scoutRunNow, scoutStatus, scoutTestBrief, scoutVoiceReport, openVoiceSettings, type ScoutStatus } from "@/lib/scout";
import { kv } from "@/lib/storage";
import { clearDigestKey, syncDigestKey } from "@/lib/scout-digest";
import { scoutFeedback } from "@/lib/scout";
import type { DiabloSettings } from "@/lib/settings";
import { hourLabel, SCOUT_CATEGORIES } from "@/shared/scout";

/** Proactive: Diablo looks through the phone in the background and tells you when something matters. */
export function ScoutPanel({ onClose, settings }: { onClose: () => void; settings: DiabloSettings }) {
  const [keyNote, setKeyNote] = useState("");
  const [voice, setVoice] = useState("");
  const [st, setSt] = useState<ScoutStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const refresh = useCallback(() => setSt(scoutStatus()), []);
  useEffect(refresh, [refresh]);

  const set = async (patch: Parameters<typeof scoutConfigure>[0]) => setSt(await scoutConfigure(patch));
  const look = async () => {
    setBusy(true);
    setNote("");
    try {
      const n = await scoutRunNow();
      const asked = await ingestScoutFindings(kv);
      setNote(n === 0 ? "Nothing new needs your attention right now." : `Found ${n} new thing${n === 1 ? "" : "s"}${asked ? `, and added ${asked} question${asked === 1 ? "" : "s"} to Tasks & inbox` : ""}.`);
    } finally {
      setBusy(false);
      refresh();
    }
  };
  const toggleDigest = async (on: boolean) => {
    setKeyNote("");
    if (on) {
      const ok = await syncDigestKey(settings);
      if (!ok) { setKeyNote("Add a Groq, Mistral, OpenRouter or Gemini key in AI providers first."); return; }
    } else clearDigestKey();
    await set({ digest: on });
  };
  const hours = (key: "quietStart" | "quietEnd" | "briefingHour", label: string) =>
    st ? (
      <View style={styles.row}>
        <Text style={[styles.value, { flex: 1 }]}>{label}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`Earlier ${label}`} onPress={() => void set({ [key]: (st[key] + 23) % 24 })} style={styles.step}>
          <MaterialIcons name="remove" size={20} color={LOOK.ink} />
        </Pressable>
        <Text style={styles.hours}>{hourLabel(st[key])}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`Later ${label}`} onPress={() => void set({ [key]: (st[key] + 1) % 24 })} style={styles.step}>
          <MaterialIcons name="add" size={20} color={LOOK.ink} />
        </Pressable>
      </View>
    ) : null;

  return (
    <View style={styles.panel}>
      <ScreenFade />
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.backBtn}>
          <MaterialIcons name="arrow-back" size={26} color={LOOK.accent} />
        </Pressable>
        <Text style={styles.title}>Proactive</Text>
      </View>
      {!scoutAvailable() || !st ? (
        <Text style={styles.hint}>This works on the Android app only.</Text>
      ) : (
        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
          <Text style={styles.hint}>Diablo can look through your files, notes and screenshots in the background, even when the app is closed, and send a short notification when something matters. Everything is checked on the phone.</Text>
          <View style={styles.card}>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.value}>Look out for me</Text>
                <Text style={styles.hint}>{st.enabled ? (st.lastRun ? `Last looked ${new Date(st.lastRun).toLocaleString()}` : "On. First look soon.") : "Off"}</Text>
              </View>
              <Switch value={st.enabled} onValueChange={(v) => void set({ enabled: v })} trackColor={{ true: LOOK.accent, false: LOOK.line }} />
            </View>
          </View>
          {st.enabled && !st.notificationsOn ? <Text style={styles.warn}>Notifications are switched off for Diablo in Android settings, so nothing can pop up.</Text> : null}
          {st.enabled && !st.batteryUnrestricted ? (
            <View style={styles.card}>
              <Text style={styles.value}>Let it run in the background</Text>
              <Text style={styles.hint}>Samsung may stop Diablo when the app is closed. Open the battery screen, choose “Unrestricted” for Diablo AI.</Text>
              <Pressable accessibilityRole="button" onPress={openBatterySettings} style={styles.btn}>
                <Text style={styles.btnText}>Open battery settings</Text>
              </Pressable>
            </View>
          ) : null}
          <Text style={styles.label}>What to watch</Text>
          <View style={styles.card}>
            {SCOUT_CATEGORIES.map((c, i) => (
              <View key={c.id} style={[styles.row, i > 0 && styles.line]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.value}>{c.label}</Text>
                  <Text style={styles.hint}>{c.hint}</Text>
                </View>
                <Switch value={st.cats[c.id]} onValueChange={(v) => void set({ cats: { [c.id]: v } })} trackColor={{ true: LOOK.accent, false: LOOK.line }} />
              </View>
            ))}
          </View>
          <Text style={styles.label}>Daily briefing</Text>
          <View style={styles.card}>
            {hours("briefingHour", "Briefing at")}
            <View style={[styles.row, styles.line]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.value}>Evening look-ahead (7 pm)</Text>
                <Text style={styles.hint}>What is due tomorrow, what is overdue, and what Diablo noticed today.</Text>
              </View>
              <Switch value={st.evening} onValueChange={(v) => void set({ evening: v })} trackColor={{ true: LOOK.accent, false: LOOK.line }} />
            </View>
            <View style={[styles.row, styles.line]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.value}>Speak it aloud</Text>
                <Text style={styles.hint}>{st.speak ? "Diablo reads the briefing out loud on its own." : "Tap Listen on the notification to hear it."}</Text>
              </View>
              <Switch value={st.speak} onValueChange={(v) => void set({ speak: v })} trackColor={{ true: LOOK.accent, false: LOOK.line }} />
            </View>
          </View>
          <Text style={styles.hint}>A short summary of what Diablo found, sent once a day. Nothing is sent on days with nothing to say.</Text>
          <Text style={styles.label}>Smarter suggestions (AI)</Text>
          <View style={styles.card}>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.value}>Daily AI look</Text>
                <Text style={styles.hint}>Once a day, in the background on Wi-Fi, Diablo sends a few short text snippets from recent screenshots, documents and notes to your own AI provider to pick what needs attention. Anything that looks private (passwords, PINs, card numbers, recovery phrases, wallet keys and addresses) is never sent. One request a day. Your AI key is kept encrypted by the phone.</Text>
              </View>
              <Switch value={st.digest} onValueChange={(v) => void toggleDigest(v)} trackColor={{ true: LOOK.accent, false: LOOK.line }} />
            </View>
          </View>
          {keyNote ? <Text style={styles.warn}>{keyNote}</Text> : null}
          {st.muted.length ? (
            <>
              <Text style={styles.label}>Stopped for now</Text>
              <View style={styles.card}>
                {st.muted.map((id) => (
                  <View key={id} style={styles.row}>
                    <Text style={[styles.value, { flex: 1 }]}>{id === "ai" ? "AI suggestions" : SCOUT_CATEGORIES.find((c) => c.id === id)?.label ?? id}</Text>
                    <Pressable accessibilityRole="button" onPress={() => { scoutFeedback(id, "reset"); refresh(); }} style={styles.step2}>
                      <Text style={styles.btnText}>Turn back on</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
              <Text style={styles.hint}>You marked these “Not useful” three times, so Diablo stopped sending them.</Text>
            </>
          ) : null}
          <Text style={styles.label}>Quiet hours</Text>
          <View style={styles.card}>
            {hours("quietStart", "Quiet from")}
            {hours("quietEnd", "Quiet until")}
          </View>
          <Text style={styles.hint}>No notifications during quiet hours; Diablo checks again afterwards. If a kind of suggestion is marked “Not useful” three times, Diablo stops sending it.</Text>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void look()} style={styles.btn}>
            <Text style={styles.btnText}>{busy ? "Looking…" : "Look now"}</Text>
          </Pressable>
          {note ? <Text style={styles.hint}>{note}</Text> : null}
          <Pressable accessibilityRole="button" onPress={() => { const r = scoutTestBrief(); setNote(r.ok ? "Playing a test briefing now…" : r.error ?? "Could not play the test."); if (r.ok) { setVoice(""); [6000, 14000, 26000].forEach((ms) => setTimeout(() => setVoice(scoutVoiceReport()), ms)); } }} style={[styles.btn, { marginTop: 8 }]}>
            <Text style={styles.btnText}>Hear a test briefing</Text>
          </Pressable>
          {voice ? <Text style={styles.hint}>Voice report: {voice}</Text> : null}
          <Pressable accessibilityRole="button" onPress={openVoiceSettings} style={[styles.btn, { marginTop: 8 }]}>
            <Text style={styles.btnText}>Phone's voice settings</Text>
          </Pressable>
          <Text style={styles.hint}>The briefing speaks on the alarm volume, like the alarm clock. On Samsung phones, set Diablo to Unrestricted in Settings, Apps, Diablo, Battery, and keep it out of Sleeping apps, or the phone may stop it.</Text>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  title: { color: LOOK.ink, fontFamily: "serif", fontSize: 22 },
  label: { color: LOOK.muted, fontSize: 12, fontWeight: "600", letterSpacing: 1, textTransform: "uppercase" },
  card: { backgroundColor: LOOK.chip, borderRadius: 16, gap: 8, padding: 12 },
  row: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 4 },
  line: { borderTopColor: LOOK.line, borderTopWidth: 1, paddingTop: 12 },
  value: { color: LOOK.ink, fontSize: 15 },
  hint: { color: LOOK.muted, fontSize: 12, lineHeight: 18 },
  warn: { color: LOOK.danger, fontSize: 13, lineHeight: 18 },
  hours: { color: LOOK.ink, fontSize: 15, minWidth: 56, textAlign: "center" },
  step: { alignItems: "center", backgroundColor: LOOK.bg, borderRadius: 999, height: 36, justifyContent: "center", width: 36 },
  btn: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, paddingVertical: 10 },
  step2: { backgroundColor: LOOK.bg, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  btnText: { color: LOOK.ink, fontSize: 14, fontWeight: "600" },
});
