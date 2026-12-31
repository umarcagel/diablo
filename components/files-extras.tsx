import { MaterialIcons } from "@expo/vector-icons";
import { Sheet } from "@/components/sheet";
import { appAlert } from "@/lib/app-alert";
import { useEffect, useState } from "react";
import { AppState, FlatList, Image, Modal, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";

import { appSizes, backupApps, fileChecksum, fileProperties, folderSize, hasUsageAccess, installedApps, openAppDetails, openUsageSettings, vaultAdd, vaultDelete, vaultExtract, vaultList, vaultLock, vaultPeek, vaultSetup, vaultStatus, vaultUnlock, wifiStart, wifiStatus, wifiStop, type AppSize, type FileProps, type InstalledApp, type VaultItem, type WifiStatus } from "@/lib/files-api";
import { backupSummary, totalAppBytes, visibleApps } from "@/shared/app-backup";
import { toggleIn } from "@/shared/files";
import { appTotal, passwordProblem, sortApps, takeOutSummary, vaultShownName } from "@/shared/vault";
import { formatBytes } from "@/shared/phone-format";
import { themedLook, themedStyles, useFilesLook } from "@/lib/files-theme";

/** Share the phone's files with a computer browser on the same Wi-Fi or hotspot. */
export function WifiSharePanel({ onClose, onNeedAccess }: { onClose: () => void; onNeedAccess: () => void }) {
  const [st, setSt] = useState<WifiStatus>(() => wifiStatus());
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const t = setInterval(() => setSt(wifiStatus()), 3000);
    return () => clearInterval(t);
  }, []);
  const start = () => {
    const r = wifiStart();
    if (!r.ok) {
      setMsg(r.error ?? "It could not start.");
      if (r.needsAccess) onNeedAccess();
      return;
    }
    setMsg("");
    setSt(r.status ?? wifiStatus());
  };
  const stop = () => {
    wifiStop();
    setSt({ running: false });
  };
  return (
    <View style={styles.full}>
      <View style={styles.head}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.round}>
          <MaterialIcons name="arrow-back" size={22} color="#1F1D1B" />
        </Pressable>
        <Text style={styles.title}>Share files over Wi-Fi</Text>
      </View>
      {st.running ? (
        <View style={{ gap: 12 }}>
          <Text style={styles.hint}>On your computer, open a web browser and type this address:</Text>
          {(st.urls ?? []).length ? (
            (st.urls ?? []).map((u) => (
              <Text key={u} selectable style={styles.url}>{u}</Text>
            ))
          ) : (
            <Text style={[styles.hint, { color: "#A31621" }]}>This phone is not on a Wi-Fi network yet. Connect to Wi-Fi, or switch on your hotspot and connect the computer to it.</Text>
          )}
          <Text style={styles.hint}>Then type this PIN:</Text>
          <Text selectable style={styles.pin}>{st.pin}</Text>
          <Text style={styles.hint}>Keep Diablo’s notification on. Sharing stops by itself after 30 minutes with no use. Only use it on a network you trust, and stop it when you are done.</Text>
          <Pressable accessibilityRole="button" onPress={stop} style={styles.primary}>
            <Text style={styles.primaryText}>Stop sharing</Text>
          </Pressable>
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          <Text style={styles.value}>See and manage this phone’s files from your computer.</Text>
          <Text style={styles.hint}>Both devices must be on the same Wi-Fi, or the computer can join this phone’s hotspot. You can browse, preview, download, upload, make folders and rename. Deleting moves files to the recycle folder, where they stay for 30 days.</Text>
          <Pressable accessibilityRole="button" onPress={start} style={styles.primary}>
            <Text style={styles.primaryText}>Start sharing</Text>
          </Pressable>
        </View>
      )}
      {msg ? <Text style={[styles.hint, { color: "#A31621", marginTop: 10 }]}>{msg}</Text> : null}
    </View>
  );
}

const when = (ms: number) => (ms ? new Date(ms).toLocaleString() : "unknown");
const length = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Everything about one file or folder, with a checksum to prove a file is unchanged. */
export function DetailsSheet({ path, onClose, onSend }: { path: string; onClose: () => void; onSend?: () => void }) {
  const { height: winH } = useWindowDimensions();
  const r = fileProperties(path);
  const p: FileProps | undefined = r.props;
  const [sum, setSum] = useState<{ sha256?: string; md5?: string; error?: string } | null>(null);
  const [working, setWorking] = useState(false);
  const [size, setSize] = useState<string | null>(null);
  const rows: [string, string][] = [];
  if (p) {
    rows.push(["Folder", "/" + p.path.split("/").slice(0, -1).join("/")]);
    rows.push(["Exact path", "/" + p.path.replace(/^\/+/, "")]);
    if (!p.dir && /\.[^./]+$/.test(p.name)) rows.push(["Extension", p.name.slice(p.name.lastIndexOf(".")).toLowerCase()]);
    rows.push([p.dir ? "Contains" : "Size", p.dir ? `${p.items ?? 0} items` : `${formatBytes(p.size)} (${p.size.toLocaleString()} bytes)`]);
    rows.push(["Changed", when(p.modified)]);
    if (p.mime) rows.push(["Type", p.mime]);
    if (p.width && p.height) rows.push(["Dimensions", `${p.width} × ${p.height}`]);
    if (p.durationMs) rows.push(["Length", length(p.durationMs)]);
    rows.push(["Can edit", p.writable ? "Yes" : "No"]);
  }
  const calc = async () => {
    setWorking(true);
    if (p?.dir) {
      const s = await folderSize(path);
      setSize(s ? `${formatBytes(s.bytes)} in ${s.files.toLocaleString()} files${s.partial ? " (some folders could not be read)" : ""}` : "Could not work it out.");
    } else {
      const c = await fileChecksum(path);
      setSum(c.ok ? c : { error: c.error ?? "It could not be read." });
    }
    setWorking(false);
  };
  return (
    <Sheet visible title={p?.name ?? "Details"} onClose={onClose} maxHeight="86%">
      <View>
        {!p ? <Text style={styles.hint}>{r.error ?? "No details."}</Text> : null}
        {rows.map(([k, v]) => (
          <View key={k} style={{ marginTop: 8 }}>
            <Text style={styles.fine}>{k}</Text>
            <Text selectable style={styles.value}>{v}</Text>
          </View>
        ))}
        {p ? (
          <View style={{ marginTop: 12 }}>
            {size ? <Text selectable style={styles.value}>{size}</Text> : null}
            {sum?.sha256 ? (
              <>
                <Text style={styles.fine}>SHA-256</Text>
                <Text selectable style={styles.mono}>{sum.sha256}</Text>
                <Text style={[styles.fine, { marginTop: 6 }]}>MD5</Text>
                <Text selectable style={styles.mono}>{sum.md5}</Text>
              </>
            ) : null}
            {sum?.error ? <Text style={[styles.hint, { color: "#A31621" }]}>{sum.error}</Text> : null}
            {onSend ? (
              <Pressable accessibilityRole="button" onPress={onSend} style={styles.secondary}>
                <Text style={styles.secondaryText}>{p.dir ? "Send this folder" : "Send this file"}</Text>
              </Pressable>
            ) : null}
            {!size && !sum?.sha256 ? (
              <Pressable accessibilityRole="button" onPress={() => void calc()} disabled={working} style={styles.secondary}>
                <Text style={styles.secondaryText}>{working ? "Working…" : p.dir ? "Work out total size" : "Work out checksum"}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}

/** Pick installed apps and save a copy of their install files in "Diablo app backups". */
export function BackupPage({ onOpenFolder }: { onOpenFolder: (folder: string) => void }) {
  const [apps, setApps] = useState<InstalledApp[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [showSystem, setShowSystem] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; folder: string } | null>(null);
  useEffect(() => {
    void installedApps().then(setApps);
  }, []);
  if (!apps) return <Text style={[styles.hint, { textAlign: "center", marginTop: 28 }]}>Looking at your apps…</Text>;
  const list = visibleApps(apps, showSystem, q);
  const run = async () => {
    setBusy(true);
    const r = await backupApps(chosen);
    setBusy(false);
    if (!r.ok || !r.result) return setResult({ text: r.error ?? "That did not work.", folder: "" });
    const parts = r.result.done.filter((d) => d.parts > 1).length;
    setResult({ text: backupSummary(r.result.done.length, r.result.failed.length, parts), folder: r.result.folder });
    setChosen([]);
  };
  return (
    <View style={{ flex: 1 }}>
      <Text style={styles.hint}>Saves each app’s install file (APK) in the “Diablo app backups” folder. This keeps the app itself, not its chats, logins or game progress.</Text>
      <View style={styles.searchRow}>
        <TextInput value={q} onChangeText={setQ} placeholder="Find an app" placeholderTextColor="#A19D96" style={styles.search} />
        <Pressable accessibilityRole="button" onPress={() => setShowSystem(!showSystem)} style={[styles.chip, showSystem && styles.chipOn]}>
          <Text style={showSystem ? styles.chipTextOn : styles.chipText}>Built-in apps</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => setChosen(chosen.length === list.length ? [] : list.map((a) => a.package))} style={styles.chip}>
          <Text style={styles.chipText}>{chosen.length === list.length && list.length ? "None" : "All"}</Text>
        </Pressable>
      </View>
      {result ? (
        <View style={styles.card}>
          <Text style={styles.value}>{result.text}</Text>
          {result.folder ? (
            <Pressable accessibilityRole="button" onPress={() => onOpenFolder(result.folder)} style={styles.secondary}>
              <Text style={styles.secondaryText}>Open the backup folder</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <FlatList
        data={list}
        keyExtractor={(a) => a.package}
        style={{ flex: 1 }}
        renderItem={({ item: a }) => {
          const on = chosen.includes(a.package);
          return (
            <Pressable accessibilityRole="button" onPress={() => setChosen(toggleIn(chosen, a.package))} style={styles.appRow}>
              <MaterialIcons name={on ? "check-box" : "check-box-outline-blank"} size={24} color={on ? "#A31621" : "#A19D96"} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={styles.value}>{a.label}</Text>
                <Text numberOfLines={1} style={styles.fine}>{a.version || "—"} · {formatBytes(a.bytes)}{a.parts > 1 ? ` · ${a.parts} parts` : ""}</Text>
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={<Text style={[styles.hint, { textAlign: "center", marginTop: 20 }]}>No apps found.</Text>}
      />
      {chosen.length ? (
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void run()} style={[styles.primary, busy && { opacity: 0.6 }]}>
          <Text style={styles.primaryText}>{busy ? "Copying…" : `Back up ${chosen.length} app${chosen.length === 1 ? "" : "s"} (${formatBytes(totalAppBytes(apps, chosen))})`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Asks for a password (archives, protected zips). */
export function PasswordPrompt({ title, hint, button, error, onSubmit, onCancel }: { title: string; hint?: string; button: string; error?: string; onSubmit: (pw: string) => void; onCancel: () => void }) {
  const [pw, setPw] = useState("");
  return (
    <Sheet visible title={title} onClose={onCancel}>
      <View>
        {hint ? <Text style={[styles.hint, { marginTop: 4 }]}>{hint}</Text> : null}
        <TextInput value={pw} onChangeText={setPw} secureTextEntry autoFocus autoCapitalize="none" autoCorrect={false} placeholder="Password" placeholderTextColor="#A19D96" style={styles.field} onSubmitEditing={() => pw && onSubmit(pw)} />
        {error ? <Text style={[styles.hint, { color: "#A31621" }]}>{error}</Text> : null}
        <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
          <Pressable accessibilityRole="button" onPress={onCancel} style={[styles.secondary, { flex: 1 }]}>
            <Text style={styles.secondaryText}>Cancel</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => pw && onSubmit(pw)} style={[styles.primary, { flex: 1, marginTop: 6 }]}>
            <Text style={styles.primaryText}>{button}</Text>
          </Pressable>
        </View>
      </View>
    </Sheet>
  );
}

/** A private, password-locked place for files. Files are encrypted on the phone; a forgotten password cannot be recovered. */
export function VaultPage({ pending, onPendingDone, onNote, onRefresh }: { pending: string[] | null; onPendingDone: () => void; onNote: (t: string) => void; onRefresh: () => void }) {
  const [st, setSt] = useState(() => vaultStatus());
  const [items, setItems] = useState<VaultItem[]>([]);
  const [sel, setSel] = useState<string[]>([]);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [peek, setPeek] = useState<{ name: string; uri?: string; text?: string; error?: string } | null>(null);

  const reload = () => {
    const l = vaultList();
    if (l.ok) setItems(l.items);
    else if (l.error === "locked") setSt({ exists: true, unlocked: false });
  };
  // Lock when the person leaves the screen or the app, and notice the automatic lock after 5 quiet minutes.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") {
        vaultLock();
        setSt(vaultStatus());
        setItems([]);
      }
    });
    return () => {
      sub.remove();
      vaultLock();
    };
  }, []);
  const addPending = async (paths: string[]) => {
    setBusy(true);
    const r = await vaultAdd(paths);
    setBusy(false);
    onPendingDone();
    if (r.ok) {
      const added = Number(r.data?.added ?? 0);
      const failed = Number(r.data?.failed ?? 0);
      onNote(`${added} file${added === 1 ? "" : "s"} moved into the vault${failed ? `, ${failed} could not be` : ""}.`);
      onRefresh();
    } else onNote(r.error ?? "That did not work.");
    reload();
  };
  useEffect(() => {
    if (st.unlocked) {
      reload();
      if (pending?.length) void addPending(pending);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.unlocked]);

  const open = async () => {
    setMsg("");
    if (!st.exists) {
      const bad = passwordProblem(pw, pw2);
      if (bad) return setMsg(bad);
    }
    setBusy(true);
    const r = st.exists ? await vaultUnlock(pw) : await vaultSetup(pw);
    setBusy(false);
    if (!r.ok) return setMsg(r.error === "wrong_password" ? "That is not the vault password." : r.error ?? "That did not work.");
    setPw("");
    setPw2("");
    setSt(vaultStatus());
  };
  const takeOut = async () => {
    setBusy(true);
    const r = await vaultExtract(sel, "");
    setBusy(false);
    setSel([]);
    if (r.ok) {
      onNote(takeOutSummary(Number(r.data?.done ?? 0), Number(r.data?.failed ?? 0)) + " They went back to the folders they came from.");
      onRefresh();
    } else onNote(r.error ?? "That did not work.");
    reload();
  };
  const remove = () => {
    appAlert("Delete from the vault?", `${sel.length} file${sel.length === 1 ? "" : "s"} will be deleted for good. They are not kept in the recycle folder.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void vaultDelete(sel).then(() => {
            setSel([]);
            reload();
          });
        },
      },
    ]);
  };
  const look = async (it: VaultItem) => {
    const r = await vaultPeek(it.id);
    if (r.ok) setPeek({ name: it.name, uri: r.data?.kind === "image" ? String(r.data.uri) : undefined, text: r.data?.kind === "text" ? String(r.data.text) : undefined });
    else setPeek({ name: it.name, error: r.error ?? "It could not be opened." });
  };

  if (!st.unlocked) {
    return (
      <View style={{ gap: 12 }}>
        <Text style={styles.value}>{st.exists ? "Enter your vault password" : "Make a private vault"}</Text>
        {!st.exists ? (
          <Text style={styles.hint}>Files you put in the vault are locked with a password only you know. Choose one you will remember: if it is forgotten, the files cannot be opened again, by anyone. Uninstalling Diablo does not delete the vault, but without the password it stays locked.</Text>
        ) : null}
        {pending?.length ? <Text style={styles.hint}>Open the vault to move {pending.length} selected item{pending.length === 1 ? "" : "s"} into it.</Text> : null}
        <TextInput value={pw} onChangeText={setPw} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="Password" placeholderTextColor="#A19D96" style={styles.field} />
        {!st.exists ? <TextInput value={pw2} onChangeText={setPw2} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="Type it again" placeholderTextColor="#A19D96" style={styles.field} /> : null}
        {msg ? <Text style={[styles.hint, { color: "#A31621" }]}>{msg}</Text> : null}
        <Pressable accessibilityRole="button" disabled={busy || !pw} onPress={() => void open()} style={[styles.primary, (busy || !pw) && { opacity: 0.6 }]}>
          <Text style={styles.primaryText}>{busy ? "Working…" : st.exists ? "Unlock" : "Create vault"}</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 }}>
        <Text style={[styles.hint, { flex: 1 }]}>{busy ? "Working…" : `${items.length} file${items.length === 1 ? "" : "s"} in the vault. It locks by itself after 5 quiet minutes.`}</Text>
        <Pressable accessibilityRole="button" onPress={() => { vaultLock(); setSt(vaultStatus()); setItems([]); }} style={styles.chip}>
          <Text style={styles.chipText}>Lock now</Text>
        </Pressable>
      </View>
      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        style={{ flex: 1 }}
        renderItem={({ item }) => {
          const on = sel.includes(item.id);
          return (
            <Pressable accessibilityRole="button" onPress={() => (sel.length ? setSel(toggleIn(sel, item.id)) : void look(item))} onLongPress={() => setSel(toggleIn(sel, item.id))} style={styles.appRow}>
              <MaterialIcons name={on ? "check-box" : "lock"} size={24} color={on ? "#A31621" : "#A19D96"} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={styles.value}>{vaultShownName(item.name)}</Text>
                <Text numberOfLines={1} style={styles.fine}>{formatBytes(item.size)}{item.name.includes("/") ? ` · in ${item.name.split("/").slice(0, -1).join("/")}` : ""}</Text>
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={<Text style={[styles.hint, { textAlign: "center", marginTop: 24 }]}>The vault is empty. In Files, select some files and tap “Vault”.</Text>}
      />
      {sel.length ? (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void takeOut()} style={[styles.primary, { flex: 1 }]}>
            <Text style={styles.primaryText}>Take out ({sel.length})</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={remove} style={[styles.secondary, { flex: 1 }]}>
            <Text style={styles.secondaryText}>Delete</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={styles.fine}>Tap a picture or text file to look at it. Press and hold to select files.</Text>
      )}
      {peek ? (
        <View style={styles.promptWrap}>
          <View style={[styles.promptCard, { maxHeight: "85%" }]}>
            <Text numberOfLines={1} style={styles.value}>{vaultShownName(peek.name)}</Text>
            {peek.uri ? <Image source={{ uri: peek.uri }} resizeMode="contain" style={{ height: 360, marginTop: 10, width: "100%" }} /> : null}
            {peek.text !== undefined ? <ScrollView style={{ marginTop: 10, maxHeight: 360 }}><Text selectable style={styles.value}>{peek.text}</Text></ScrollView> : null}
            {peek.error ? <Text style={[styles.hint, { marginTop: 8 }]}>{peek.error}</Text> : null}
            <Pressable accessibilityRole="button" onPress={() => setPeek(null)} style={[styles.primary, { marginTop: 12 }]}>
              <Text style={styles.primaryText}>Close</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** How much space each app really uses. Android only shares this once the person switches on "usage access" for Diablo. */
export function AppSizesPage() {
  const [allowed, setAllowed] = useState(() => hasUsageAccess());
  const [rows, setRows] = useState<AppSize[] | null>(null);
  const [total, setTotal] = useState(0);
  const [showSystem, setShowSystem] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") setAllowed(hasUsageAccess());
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!allowed) return;
    void appSizes().then((r) => {
      if (r.ok) {
        setRows(r.items);
        setTotal(r.total);
      } else setErr(r.error ?? "That did not work.");
    });
  }, [allowed]);
  if (!allowed) {
    return (
      <View style={{ gap: 12 }}>
        <Text style={styles.value}>See what each app uses</Text>
        <Text style={styles.hint}>Android keeps app sizes private. To show them, Diablo needs the “usage access” switch. Tap the button, choose Diablo AI in the list and switch it on. Diablo only reads sizes: it does not see what you do in other apps.</Text>
        <Pressable accessibilityRole="button" onPress={openUsageSettings} style={styles.primary}>
          <Text style={styles.primaryText}>Open the setting</Text>
        </Pressable>
      </View>
    );
  }
  if (err) return <Text style={styles.hint}>{err}</Text>;
  if (!rows) return <Text style={[styles.hint, { textAlign: "center", marginTop: 28 }]}>Measuring your apps…</Text>;
  const list = sortApps(rows, showSystem);
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 }}>
        <Text style={[styles.hint, { flex: 1 }]}>All apps together use {formatBytes(total)}. Tap an app to open its settings, where you can clear its cache.</Text>
        <Pressable accessibilityRole="button" onPress={() => setShowSystem(!showSystem)} style={[styles.chip, showSystem && styles.chipOn]}>
          <Text style={showSystem ? styles.chipTextOn : styles.chipText}>Built-in</Text>
        </Pressable>
      </View>
      <FlatList
        data={list}
        keyExtractor={(a) => a.package}
        renderItem={({ item: a }) => (
          <Pressable accessibilityRole="button" onPress={() => openAppDetails(a.package)} style={styles.appRow}>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={styles.value}>{a.label}</Text>
              <Text numberOfLines={1} style={styles.fine}>App {formatBytes(a.app)} · Data {formatBytes(a.data)} · Cache {formatBytes(a.cache)}</Text>
            </View>
            <Text style={styles.value}>{formatBytes(appTotal(a))}</Text>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = themedStyles(StyleSheet.create({
  full: { ...StyleSheet.absoluteFillObject, backgroundColor: "#FFFFFF", padding: 16, paddingTop: 16 + (StatusBar.currentHeight ?? 24) },
  head: { alignItems: "center", flexDirection: "row", gap: 12, marginBottom: 14 },
  round: { alignItems: "center", backgroundColor: "#F9F8F5", borderRadius: 999, height: 42, justifyContent: "center", width: 42 },
  title: { color: "#1F1D1B", fontFamily: "serif", fontSize: 22 },
  value: { color: "#1F1D1B", fontSize: 15 },
  hint: { color: "#77736D", fontSize: 13, lineHeight: 19 },
  fine: { color: "#77736D", fontSize: 12 },
  mono: { color: "#1F1D1B", fontFamily: "monospace", fontSize: 11 },
  url: { color: "#A31621", fontSize: 22, fontWeight: "700" },
  pin: { color: "#1F1D1B", fontSize: 40, fontWeight: "700", letterSpacing: 8 },
  primary: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, marginTop: 6, paddingVertical: 12 },
  primaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  secondary: { alignItems: "center", borderColor: "#E7E4DE", borderRadius: 999, borderWidth: 1, marginTop: 6, paddingVertical: 12 },
  secondaryText: { color: "#1F1D1B", fontSize: 14, fontWeight: "600" },
  promptWrap: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "center", padding: 24 },
  sheetDim: { alignItems: "stretch", backgroundColor: "rgba(0,0,0,0.45)", flex: 1, justifyContent: "center", padding: 20 },
  promptCard: { backgroundColor: "#FFFFFF", borderRadius: 16, elevation: 6, padding: 18 },
  card: { backgroundColor: "#F9F8F5", borderRadius: 16, gap: 8, marginVertical: 8, padding: 14 },
  searchRow: { alignItems: "center", flexDirection: "row", gap: 8, marginVertical: 8 },
  search: { backgroundColor: "#F9F8F5", borderRadius: 999, color: "#1F1D1B", flex: 1, fontSize: 13, paddingHorizontal: 12, paddingVertical: 8 },
  chip: { backgroundColor: "#F9F8F5", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipOn: { backgroundColor: "#A31621" },
  chipText: { color: "#1F1D1B", fontSize: 12, fontWeight: "600" },
  chipTextOn: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  field: { backgroundColor: "#F9F8F5", borderRadius: 12, color: "#1F1D1B", fontSize: 15, marginTop: 10, paddingHorizontal: 12, paddingVertical: 10 },
  appRow: { alignItems: "center", flexDirection: "row", gap: 12, minHeight: 52, paddingVertical: 6 },
}));
