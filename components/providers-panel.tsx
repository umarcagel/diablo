import { ScreenFade } from "@/components/screen-fade";
import { usageToday, usageWeekTotal } from "@/lib/usage";
import { SCREEN_PANEL } from "@/constants/screen";
import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { openLink } from "@/components/key-links";
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Press as Pressable } from "@/components/press";

import { testProvider } from "@/lib/direct";
import { getKey, removeKey, saveKey, validateKey } from "@/lib/providers-store";
import type { DiabloSettings } from "@/lib/settings";
import { PROVIDERS, PROVIDER_ORDER, type ProviderId } from "@/shared/providers";

type Props = {
  settings: DiabloSettings;
  onSettingsChange: (next: DiabloSettings) => void;
  /** Called whenever a key is added or removed. */
  onKeysChanged: () => void;
  onClose: () => void;
};

/** Add keys for each AI provider, pick the default, and let Diablo switch automatically. */
export function ProvidersPanel({ settings, onSettingsChange, onKeysChanged, onClose }: Props) {
  const [usageLine, setUsageLine] = useState("");
  useEffect(() => {
    void Promise.all([usageToday(), usageWeekTotal()]).then(([t, w]) => {
      const parts = Object.entries(t).map(([id, n]) => `${PROVIDERS[id as ProviderId]?.name ?? id}: ${n}`);
      setUsageLine(`AI requests today: ${parts.length ? parts.join(", ") : "none"}. Last 7 days: ${w}.`);
    });
  }, []);
  const [saved, setSaved] = useState<Record<ProviderId, boolean>>({
    openrouter: false,
    gemini: false,
    groq: false,
    mistral: false,
  });
  const [drafts, setDrafts] = useState<Partial<Record<ProviderId, string>>>({});
  const [notes, setNotes] = useState<Partial<Record<ProviderId, { text: string; good: boolean }>>>({});
  const [testing, setTesting] = useState<ProviderId | null>(null);

  const refresh = useCallback(async () => {
    const next = { openrouter: false, gemini: false, groq: false, mistral: false } as Record<ProviderId, boolean>;
    for (const id of PROVIDER_ORDER) next[id] = Boolean(await getKey(id));
    setSaved(next);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const note = (id: ProviderId, text: string, good = false) =>
    setNotes((n) => ({ ...n, [id]: { text, good } }));

  const save = async (id: ProviderId) => {
    const draft = drafts[id] ?? "";
    const problem = validateKey(draft);
    if (problem) return note(id, problem);
    try {
      await saveKey(id, draft);
      setDrafts((d) => ({ ...d, [id]: "" }));
      // The first key you add becomes the default automatically.
      const anySaved = Object.values(saved).some(Boolean);
      if (!anySaved) onSettingsChange({ ...settings, defaultProvider: id });
      note(id, "Saved securely on this phone. Tap Test to check it.", true);
      await refresh();
      onKeysChanged();
    } catch {
      note(id, "This phone couldn't save the key securely. Try again.");
    }
  };

  const remove = async (id: ProviderId) => {
    await removeKey(id);
    note(id, "Key removed from this phone.", true);
    await refresh();
    onKeysChanged();
  };

  const test = async (id: ProviderId) => {
    const key = await getKey(id);
    if (!key) return note(id, "Save a key first.");
    setTesting(id);
    const result = await testProvider(id, key, settings.models[id]);
    setTesting(null);
    note(id, result.ok ? `Works. The model replied “${result.reply.trim()}”.` : result.error, result.ok);
  };

  const setModel = (id: ProviderId, text: string) => {
    const models = { ...settings.models };
    if (text.trim()) models[id] = text.trim();
    else delete models[id];
    onSettingsChange({ ...settings, models });
  };

  const savedCount = Object.values(saved).filter(Boolean).length;

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close AI providers" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
      <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close AI providers" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={styles.title}>Keys & default</Text>
          </View>
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Text style={styles.body}>
            Keys are stored only in this phone&apos;s secure storage and sent only to the provider they belong to.
          </Text>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.value}>Switch automatically</Text>
              <Text style={styles.hint}>
                If the default is rate limited, out of quota or down, Diablo uses your next saved provider and tells you.
              </Text>
            </View>
            <Switch value={settings.autoSwitch} onValueChange={(v) => onSettingsChange({ ...settings, autoSwitch: v })} />
          </View>

          {PROVIDER_ORDER.map((id) => {
            const info = PROVIDERS[id];
            const isDefault = settings.defaultProvider === id && saved[id];
            const n = notes[id];
            return (
              <View key={id} style={[styles.card, isDefault && styles.cardDefault]}>
                <View style={styles.cardHeader}>
                  <Text style={styles.cardTitle}>{info.name}</Text>
                  {saved[id] ? (
                    <Text style={styles.badgeOk}>{isDefault ? "Default" : "Key saved"}</Text>
                  ) : (
                    <Text style={styles.badgeOff}>No key</Text>
                  )}
                </View>
                <Text style={styles.hint}>
                  {info.stt ? "Can transcribe voice" : "Chat only (no voice transcription)"}
                </Text>
                <Pressable android_disableSound accessibilityRole="link" accessibilityLabel={`Get a ${info.name} key`} onPress={() => openLink(`https://${info.keyHelp}`)} style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 }}>
                  <MaterialIcons name="open-in-new" size={15} color="#A31621" />
                  <Text style={{ color: "#A31621", fontSize: 14, fontWeight: "600" }}>Get a key at {info.keyHelp}</Text>
                </Pressable>

                <TextInput
                  accessibilityLabel={`${info.name} API key`}
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={(t) => setDrafts((d) => ({ ...d, [id]: t }))}
                  placeholder={saved[id] ? "Key saved. Paste a new one to replace it" : info.keyPlaceholder}
                  placeholderTextColor="#77736D"
                  secureTextEntry
                  style={styles.input}
                  value={drafts[id] ?? ""}
                />
                <View style={styles.row}>
                  <Pressable android_disableSound accessibilityRole="button" onPress={() => void save(id)} style={styles.primary}>
                    <Text style={styles.primaryText}>Save key</Text>
                  </Pressable>
                  <Pressable android_disableSound
                    accessibilityRole="button"
                    disabled={!saved[id] || testing !== null}
                    onPress={() => void test(id)}
                    style={[styles.secondary, { opacity: saved[id] && testing === null ? 1 : 0.45 }]}
                  >
                    <Text style={styles.secondaryText}>{testing === id ? "Testing…" : "Test"}</Text>
                  </Pressable>
                </View>
                {saved[id] ? (
                  <View style={styles.row}>
                    {!isDefault ? (
                      <Pressable android_disableSound
                        accessibilityRole="button"
                        onPress={() => onSettingsChange({ ...settings, defaultProvider: id })}
                        style={styles.secondary}
                      >
                        <Text style={styles.secondaryText}>Make default</Text>
                      </Pressable>
                    ) : null}
                    <Pressable android_disableSound accessibilityRole="button" onPress={() => void remove(id)} style={styles.secondary}>
                      <Text style={[styles.secondaryText, { color: "#B4233C" }]}>Remove key</Text>
                    </Pressable>
                  </View>
                ) : null}

                {info.native === "gemini" ? (
                  <Text style={styles.hint}>Model: {info.defaultModel} (fixed)</Text>
                ) : (
                  <>
                    <Text style={styles.label}>Model (optional)</Text>
                    <TextInput
                      accessibilityLabel={`${info.name} model`}
                      autoCapitalize="none"
                      autoCorrect={false}
                      defaultValue={settings.models[id] ?? ""}
                      onEndEditing={(e) => setModel(id, e.nativeEvent.text)}
                      placeholder={info.defaultModel}
                      placeholderTextColor="#77736D"
                      style={styles.input}
                    />
                  </>
                )}
                {n ? <Text style={[styles.note, { color: n.good ? "#2E9E5B" : "#B4233C" }]}>{n.text}</Text> : null}
              </View>
            );
          })}

          <Text style={styles.hint}>
            {savedCount === 0
              ? "Add at least one key to start chatting."
              : savedCount === 1
                ? "Add a second provider to let Diablo switch when one is rate limited."
                : `Order when switching: default first, then ${PROVIDER_ORDER.filter((p) => p !== settings.defaultProvider && saved[p])
                    .map((p) => PROVIDERS[p].name)
                    .join(", ")}.`}
          </Text>
          <Text style={[styles.hint, { marginTop: 10 }]}>{usageLine}</Text>
          <View style={{ height: 24 }} />
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.28)" },
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  eyebrow: { color: "#A31621", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 22 },
  close: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  body: { color: "#77736D", fontSize: 14, lineHeight: 21 },
  switchRow: { alignItems: "center", flexDirection: "row", gap: 12, marginBottom: 6, marginTop: 14 },
  value: { color: "#1F1D1B", fontSize: 15 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18, marginTop: 4 },
  card: { backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, marginTop: 14, padding: 14 },
  cardDefault: { borderColor: "#A31621" },
  cardHeader: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  cardTitle: { color: "#1F1D1B", fontSize: 17, fontWeight: "700" },
  badgeOk: { color: "#2E9E5B", fontSize: 12, fontWeight: "700" },
  badgeOff: { color: "#77736D", fontSize: 12 },
  input: { backgroundColor: "#FFFFFF", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, color: "#1F1D1B", fontSize: 14, marginTop: 10, paddingHorizontal: 12, paddingVertical: 10 },
  label: { color: "#A31621", fontSize: 12, fontWeight: "700", marginTop: 12 },
  row: { flexDirection: "row", gap: 8, marginTop: 10 },
  primary: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, flex: 1, paddingVertical: 12 },
  primaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  secondary: { alignItems: "center", backgroundColor: "#FFFFFF", borderColor: "#E7E4DE", borderRadius: 999, borderWidth: 1, flex: 1, paddingVertical: 12 },
  secondaryText: { color: "#A31621", fontSize: 14, fontWeight: "600" },
  note: { fontSize: 13, lineHeight: 19, marginTop: 10 },
});
