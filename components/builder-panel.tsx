import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Linking, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { Press as Pressable } from "@/components/press";
import { ScreenFade } from "@/components/screen-fade";
import { SCREEN_PANEL } from "@/constants/screen";
import { copyText } from "@/lib/clipboard";
import {
  advance, addNeed, buildNewApp, buildSelfChange, changeApp, connect, disconnect, getToken, loadBuilder, makePlan, publishWeb,
  setModel, startMerge, stopProject, type BuilderState, type Outcome,
} from "@/lib/builder";
import { DEFAULT_BUILD_MODEL, stateLine, type Project } from "@/shared/builder";
import { improveRequest } from "@/shared/score";

const TOKEN_URL = "https://github.com/settings/tokens/new?scopes=repo,workflow&description=Diablo%20builder";

export function BuilderPanel({ onClose }: { onClose: () => void }) {
  const [st, setSt] = useState<BuilderState | null>(null);
  const [connected, setConnected] = useState(false);
  const [token, setToken] = useState("");
  const [title, setTitle] = useState("");
  const [request, setRequest] = useState("");
  const [about, setAbout] = useState("");
  const [model, setModelText] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [changeFor, setChangeFor] = useState<string | null>(null);
  const [changeText, setChangeText] = useState("");
  const alive = useRef(true);

  const reload = useCallback(async () => {
    const s = await loadBuilder();
    if (!alive.current) return;
    setSt(s);
    setModelText((m) => m || s.model);
    setConnected(Boolean(await getToken()));
  }, []);
  useEffect(() => { alive.current = true; void reload(); return () => { alive.current = false; }; }, [reload]);

  // While something is being checked, look again every 15 seconds.
  useEffect(() => {
    const t = setInterval(async () => {
      const s = await loadBuilder();
      const open = s.projects.filter((p) => p.state === "checking" || (p.state === "passed" && p.merging));
      if (!open.length || !(await getToken())) return;
      for (const p of open) await advance(p, setStatus);
      void reload();
    }, 15000);
    return () => clearInterval(t);
  }, [reload]);

  const finish = async (r: Outcome) => {
    setBusy(false);
    if (r.ok) { setStatus("Saved to GitHub. Diablo is now watching the check."); setTitle(""); setRequest(""); setAbout(""); setChangeFor(null); setChangeText(""); }
    else setStatus(r.error);
    void reload();
  };
  const needTitle = () => { if (!request.trim()) { setStatus("Say what you want first."); return null; } return (title.trim() || request.trim().split(/\s+/).slice(0, 4).join(" ")); };

  const doConnect = async () => {
    setBusy(true);
    const r = await connect(token);
    setBusy(false);
    if (r.ok) { setToken(""); setStatus(`Connected as ${r.login}.`); } else setStatus(r.error);
    void reload();
  };
  /** Shows the plan in plain words first. Nothing is written until the user says Go. */
  const planThen = async (kind: "app" | "self" | "change", t: string, req: string, extra: string, go: () => Promise<void>, repo = "") => {
    setBusy(true); setStatus("Thinking about the plan…");
    const r = await makePlan(kind, t, req, setStatus, repo);
    setBusy(false);
    if (!r.ok) { setStatus(r.error); return; }
    setStatus("Here is the plan. Nothing has been made yet.");
    Alert.alert("The plan", `${r.plan}\n\n${extra}`, [
      { text: "Not yet", style: "cancel" },
      { text: "Go", onPress: () => { setBusy(true); setStatus("Starting…"); void go(); } },
    ]);
  };
  const newApp = async () => {
    const t = needTitle(); if (!t) return;
    await planThen("app", t, request, "Diablo will make a private app on GitHub and have it checked. It is not tried on a phone until you try it.", async () => { await finish(await buildNewApp(t, request, setStatus, about)); });
  };
  const selfChange = async () => {
    const t = needTitle(); if (!t) return;
    await planThen("self", t, request, "It is written on a separate branch and checked. Nothing goes into Diablo until you say yes after the check.", async () => { await finish(await buildSelfChange(t, request, setStatus)); });
  };
  const improve = () => {
    const req = improveRequest();
    if (!req) { setStatus("Nothing to improve: I pass every test sentence I have."); return; }
    Alert.alert("Improve my own score?", "Diablo will write a change aimed at the test sentences it still gets wrong, on a separate branch. GitHub's check refuses it if the score would go down, and nothing goes into Diablo until you say yes.", [
      { text: "Cancel", style: "cancel" },
      { text: "Go", onPress: async () => { setBusy(true); setStatus("Starting…"); await finish(await buildSelfChange("Improve my score", req, setStatus)); } },
    ]);
  };
  const saveModel = async () => { await setModel(model); setStatus("Model saved."); void reload(); };
  const merge = (p: Project) => Alert.alert("Put this change into Diablo?", "It passed its automatic check, but it has not been tried on a phone. Diablo will add a new version number, merge it, and GitHub will start building a new app. Nothing is deleted.", [
    { text: "Not now", style: "cancel" },
    { text: "Yes, put it in", onPress: async () => { await startMerge(p); setStatus("Working on it. You can close this screen."); void reload(); } },
  ]);
  const web = (p: Project) => Alert.alert("Make a web address?", "This makes the repository public so anyone with the address can open the app and read its code. Keep it private if the app holds anything personal.", [
    { text: "Keep private", style: "cancel" },
    { text: "Make it public", onPress: async () => { try { const n = await publishWeb(p); setStatus(`Address: ${n.pages} (it can take a minute to start working).`); } catch (e) { setStatus(e instanceof Error ? e.message : "That did not work."); } void reload(); } },
  ]);
  const askChange = async (p: Project) => { if (!changeText.trim()) { setStatus("Say what to change first."); return; } await planThen("change", p.title, changeText, "Diablo will change the app and have it checked.", async () => { await finish(await changeApp(p, changeText, setStatus)); }, p.repo); };

  const repoUrl = (p: Project) => `https://github.com/${p.repo}${p.kind === "self" ? `/tree/${p.branch}` : ""}`;

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
        <ScreenFade />
        <View style={styles.header}>
          <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <Text numberOfLines={1} style={styles.title}>Builder</Text>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {status ? <Text style={styles.status}>{status}</Text> : null}

          {!connected ? (
            <>
              <Text style={styles.section}>Connect GitHub</Text>
              <Text style={styles.hint}>Diablo keeps your apps and its own upgrades on GitHub and has GitHub check them. It needs a token from your GitHub account, once.</Text>
              <Text style={styles.step}>1. Tap “Make the token” below, sign in, scroll down and tap Generate token.</Text>
              <Text style={styles.step}>2. Copy the token (starts with ghp_), come back here and paste it.</Text>
              <Pressable android_disableSound accessibilityRole="button" onPress={() => void Linking.openURL(TOKEN_URL)} style={[styles.secondary, { marginTop: 10 }]}>
                <Text style={styles.secondaryText}>Make the token</Text>
              </Pressable>
              <TextInput accessibilityLabel="GitHub token" autoCapitalize="none" autoCorrect={false} secureTextEntry onChangeText={setToken} placeholder="Paste the token" placeholderTextColor="#85817B" style={styles.input} value={token} />
              <Pressable android_disableSound accessibilityRole="button" disabled={busy} onPress={() => void doConnect()} style={[styles.primary, busy && { opacity: 0.5 }]}>
                <Text style={styles.primaryText}>Connect</Text>
              </Pressable>
              <Text style={styles.hint}>The token stays in this phone's secure storage. It is never sent to any AI and never put on GitHub.</Text>
            </>
          ) : (
            <>
              <Text style={styles.section}>What should Diablo make?</Text>
              <Text style={styles.hint}>Describe it in your own words. A new app is a small web app saved in its own private GitHub repository. A change to Diablo is written on a separate branch and only goes in when you say yes.</Text>
              <TextInput accessibilityLabel="Name" onChangeText={setTitle} placeholder="Name (optional)" placeholderTextColor="#85817B" style={styles.input} value={title} />
              <TextInput accessibilityLabel="What to make" multiline onChangeText={setRequest} placeholder="For example: a tip calculator with big buttons" placeholderTextColor="#85817B" style={[styles.input, { minHeight: 90, textAlignVertical: "top" }]} value={request} />
              <TextInput accessibilityLabel="About the app" onChangeText={setAbout} placeholder="Who is it for, and what must never happen? (optional)" placeholderTextColor="#85817B" style={styles.input} value={about} />
              <Pressable android_disableSound accessibilityRole="button" disabled={busy} onPress={() => void newApp()} style={[styles.primary, busy && { opacity: 0.5 }]}>
                <Text style={styles.primaryText}>{busy ? "Working…" : "Make a new app"}</Text>
              </Pressable>
              <Pressable android_disableSound accessibilityRole="button" disabled={busy} onPress={() => void selfChange()} style={[styles.secondary, { marginTop: 10 }, busy && { opacity: 0.5 }]}>
                <Text style={styles.secondaryText}>Change Diablo itself</Text>
              </Pressable>
              <Pressable android_disableSound accessibilityRole="button" disabled={busy} onPress={improve} style={[styles.secondary, { marginTop: 10 }, busy && { opacity: 0.5 }]}>
                <Text style={styles.secondaryText}>Improve my own score</Text>
              </Pressable>

              <Text style={styles.section}>Projects</Text>
              {st && st.projects.length === 0 ? <Text style={styles.hint}>Nothing yet.</Text> : null}
              {st?.projects.map((p) => (
                <View key={p.id} style={styles.card}>
                  <Text style={styles.cardTitle}>{p.title}</Text>
                  <Text style={styles.hint}>{p.kind === "self" ? "Change to Diablo" : "App"} · {p.merging && p.state !== "merged" ? "Being put into Diablo…" : stateLine(p)}{p.tries ? ` · ${p.tries} automatic fix${p.tries > 1 ? "es" : ""}` : ""}</Text>
                  {p.message ? <Text style={[styles.hint, { color: p.state === "failed" ? "#B4233C" : "#4A4743" }]}>{p.message}</Text> : null}
                  {p.pages ? <Text style={styles.hint}>{p.pages}</Text> : null}
                  <View style={styles.row}>
                    <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Open on GitHub" onPress={() => void Linking.openURL(repoUrl(p))} style={styles.icon}>
                      <MaterialIcons name="open-in-new" size={20} color="#1F1D1B" />
                    </Pressable>
                    <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Copy the address" onPress={() => void copyText(repoUrl(p)).then(() => setStatus("Address copied."))} style={styles.icon}>
                      <MaterialIcons name="content-copy" size={20} color="#1F1D1B" />
                    </Pressable>
                    {p.kind === "self" && p.state === "passed" && !p.merging ? (
                      <Pressable android_disableSound accessibilityRole="button" onPress={() => merge(p)} style={styles.small}><Text style={styles.primaryText}>Put into Diablo</Text></Pressable>
                    ) : null}
                    {p.kind === "app" && p.state !== "stopped" ? (
                      <Pressable android_disableSound accessibilityRole="button" onPress={() => setChangeFor(changeFor === p.id ? null : p.id)} style={styles.smallLight}><Text style={styles.secondaryText}>Change</Text></Pressable>
                    ) : null}
                    {p.kind === "app" && !p.pages ? (
                      <Pressable android_disableSound accessibilityRole="button" onPress={() => web(p)} style={styles.smallLight}><Text style={styles.secondaryText}>Web address</Text></Pressable>
                    ) : null}
                    {(p.state === "failed" || p.state === "checking") && p.state !== "stopped" ? (
                      <Pressable android_disableSound accessibilityRole="button" onPress={() => void stopProject(p).then(reload)} style={styles.smallLight}><Text style={styles.secondaryText}>Stop</Text></Pressable>
                    ) : null}
                  </View>
                  {changeFor === p.id ? (
                    <>
                      <TextInput accessibilityLabel="What to change" multiline onChangeText={setChangeText} placeholder="What should change?" placeholderTextColor="#85817B" style={[styles.input, { minHeight: 70, textAlignVertical: "top" }]} value={changeText} />
                      <Pressable android_disableSound accessibilityRole="button" disabled={busy} onPress={() => void askChange(p)} style={[styles.primary, busy && { opacity: 0.5 }]}><Text style={styles.primaryText}>Make the change</Text></Pressable>
                    </>
                  ) : null}
                </View>
              ))}

              <Text style={styles.section}>For Claude</Text>
              <Text style={styles.hint}>Things the builder cannot do alone (native code, new packages, permissions) are kept here. Copy them to Claude when you want them built.</Text>
              {st?.needs.map((n, i) => (
                <View key={i} style={styles.card}>
                  <Text style={styles.hint}>{n.text}</Text>
                  <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Copy" onPress={() => void copyText(n.text).then(() => setStatus("Copied."))} style={styles.icon}><MaterialIcons name="content-copy" size={20} color="#1F1D1B" /></Pressable>
                </View>
              ))}
              {st && st.needs.length === 0 ? <Text style={styles.hint}>Empty.</Text> : null}
              <Pressable android_disableSound accessibilityRole="button" onPress={() => { if (request.trim()) void addNeed(request).then(() => { setStatus("Added to the list for Claude."); void reload(); }); else setStatus("Write it in the box above first."); }} style={[styles.secondary, { marginTop: 10 }]}>
                <Text style={styles.secondaryText}>Add the text above to this list</Text>
              </Pressable>

              <Text style={styles.section}>Settings</Text>
              <Text style={styles.hint}>The AI model used for writing code (through OpenRouter). Pick any coding model name from openrouter.ai/models. If OpenRouter fails, Diablo tries Groq and Mistral.</Text>
              <TextInput accessibilityLabel="Model" autoCapitalize="none" autoCorrect={false} onChangeText={setModelText} placeholder={DEFAULT_BUILD_MODEL} placeholderTextColor="#85817B" style={styles.input} value={model} />
              <Pressable android_disableSound accessibilityRole="button" onPress={() => void saveModel()} style={styles.secondary}><Text style={styles.secondaryText}>Save the model</Text></Pressable>
              <Pressable android_disableSound accessibilityRole="button" onPress={() => Alert.alert("Disconnect GitHub?", "The token is removed from this phone. Your repositories and projects stay.", [{ text: "Cancel", style: "cancel" }, { text: "Disconnect", onPress: () => void disconnect().then(reload) }])} style={[styles.secondary, { marginTop: 10 }]}>
                <Text style={styles.secondaryText}>Disconnect GitHub</Text>
              </Pressable>
              <Text style={styles.hint}>Rules: the builder only uses repositories it made itself (diablo-app-…) and Diablo's own. It never writes to Diablo's main branch without your yes, never touches native code, packages, workflow files or its own safety rules, and deletes nothing.</Text>
            </>
          )}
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
  title: { color: "#1F1D1B", flex: 1, fontFamily: "serif", fontSize: 22 },
  status: { backgroundColor: "#F0EEE9", borderRadius: 12, color: "#1F1D1B", fontSize: 14, lineHeight: 20, marginBottom: 6, padding: 12 },
  section: { color: "#1F1D1B", fontFamily: "serif", fontSize: 20, marginTop: 20 },
  hint: { color: "#4A4743", fontSize: 14, lineHeight: 21, marginTop: 6 },
  step: { color: "#4A4743", fontSize: 14, lineHeight: 21, marginTop: 6 },
  input: { backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, color: "#1F1D1B", fontSize: 14, marginBottom: 10, marginTop: 12, padding: 12 },
  primary: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, paddingVertical: 14 },
  primaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  secondary: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 999, paddingVertical: 14 },
  secondaryText: { color: "#1F1D1B", fontSize: 14, fontWeight: "600" },
  card: { backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, marginTop: 10, padding: 12 },
  cardTitle: { color: "#1F1D1B", fontSize: 16, fontWeight: "700" },
  row: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  icon: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 999, height: 38, justifyContent: "center", width: 38 },
  small: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  smallLight: { alignItems: "center", backgroundColor: "#F0EEE9", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
});
