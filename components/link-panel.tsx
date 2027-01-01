import { MaterialIcons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { AppState, BackHandler, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { useCallback, useEffect, useRef, useState } from "react";

import { Sheet, SheetGroup, SheetRow } from "@/components/sheet";
import { calm, setIfChanged } from "@/lib/calm";
import { QrCode } from "@/components/qr-code";
import { QrScanner } from "@/components/qr-scanner";
import { SCREEN_PANEL } from "@/constants/screen";
import { appAlert } from "@/lib/app-alert";
import { runReconnect } from "@/lib/reconnect-flow";
import { copyText } from "@/lib/clipboard";
import { nextSample, speedText, type Sample } from "@/shared/transfer-speed";
import { setNickname, peerLive, pollPeers, clearNeedsReconnect, needsReconnect, DOWNLOAD_DIR, approvePc, ask, browse, fetchFile, fetchFolder, findNearby, getConfig, hasLink, joinPhone, nativeLink, progress, pullInbox, receiving, openFolder, ringPhone, hello, getShareNotes, setShareNotes, getCommands, setCommands, getAutoSend, getAutoTargets, setAutoTargets, setAutoSend, saveReceived, sendFile, sendItem, sendToPc, setSort, startPairing, startPcPairing, stopPairing, stopPcPairing, clipboardNow, listQueue, removeQueued, retryQueued, type Entry, PACK_OVER, batteryOk, checkPeer, runSelfCheck, refreshPeer, pullPending, sendTestFile, clearSendLog, manufacturer, networkInfo, openBatterySettings, packFiles, sendLog, type LogEntry } from "@/lib/link";
import { addNote, addTask, kv } from "@/lib/storage";
import { contactsVcf, fileSizeOf, removeFile } from "@/lib/link-extras";
import { VoiceRecorder } from "@/components/note-voice";
import { createAudioPlayer } from "expo-audio";
import { openItem as openWithApp } from "@/lib/files-api";
import { SHARE_CHOICES, destFolder, fileNameOf, formatCode, formatPin, humanSize, isShared, isValidCode, parentOf, parseScan, queueLine, whenLine, autoLabel, toggleTarget, type QueueEntry, percent, phoneQrText, titleOf, toggleShared, type LinkConfig, type Nearby, type Pc, type Peer, type Received } from "@/shared/link";
import type { SharePayload } from "@/shared/share";
import { RefreshButton } from "@/components/refresh-button";
import { DevicesExtras } from "@/components/devices-extras";
import { PcRemotePanel } from "@/components/pc-remote-panel";
import { liveText } from "@/shared/peer-live";

const ICON: Record<string, "description" | "check-circle-outline" | "link" | "notes" | "content-paste" | "insert-drive-file" | "notifications-active"> = { note: "description", task: "check-circle-outline", link: "link", text: "notes", clip: "content-paste", file: "insert-drive-file", ring: "notifications-active" };
const LABEL: Record<string, string> = { note: "Note", task: "Task", link: "Link", text: "Text", clip: "Text", file: "File", ring: "Looked for this phone" };

export function LinkPanel({ onClose, pending, onPendingDone, start }: { onClose: () => void; pending?: SharePayload | null; onPendingDone?: () => void; start?: "phone" | "ring" | "clipboard" | "add" | "voice" }) {
  const [cfg, setCfg] = useState<LinkConfig>(getConfig());
  const [received, setReceived] = useState<Received[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [bar, setBar] = useState({ name: "", total: 0, done: 0, active: false });
  const sampleRef = useRef<Sample | null>(null);
  const [speed, setSpeed] = useState("");
  useEffect(() => {
    if (!bar.active || !bar.total) {
      sampleRef.current = null;
      setSpeed("");
      return;
    }
    sampleRef.current = nextSample(sampleRef.current, Date.now(), bar.done, bar.name);
    setSpeed(speedText(sampleRef.current, bar.total));
  }, [bar.done, bar.name, bar.active, bar.total]);
  // Ticked files in the other phone's folders (long-press a file to start picking).
  const [picked, setPicked] = useState<string[]>([]);
  const [battery, setBattery] = useState<{ pid: string; text: string } | null>(null);
  const [auto, setAuto] = useState<"off" | "shots" | "all">("off");
  const [autoSheet, setAutoSheet] = useState(false);
  const [showOlder, setShowOlder] = useState(false);
  const [targetSheet, setTargetSheet] = useState(false);
  const [targets, setTargets] = useState<string[] | null>(null);

  const [peerSheet, setPeerSheet] = useState<Peer | null>(null);
  const [addSheet, setAddSheet] = useState(false);
  const [codeSheet, setCodeSheet] = useState<string | null>(null);
  const [findSheet, setFindSheet] = useState(false);
  const [nearby, setNearby] = useState<Nearby[] | null>(null);
  const [pickNear, setPickNear] = useState<Nearby | null>(null);
  const [codeIn, setCodeIn] = useState("");
  const [textSheet, setTextSheet] = useState<Peer | null>(null);
  const [pcCmd, setPcCmd] = useState<Peer | null>(null);
  const [remotePeer, setRemotePeer] = useState<Peer | null>(null);
  const [cmdText, setCmdText] = useState("");
  const [isPcPeer, setIsPcPeer] = useState<string>("");
  const [text, setText] = useState("");
  const [folders, setFolders] = useState(false);
  const [rename, setRename] = useState<Peer | null>(null);
  const [nameIn, setNameIn] = useState("");
  const [myName, setMyName] = useState(false);
  const [view, setView] = useState<{ peer: Peer; path: string; entries: Entry[]; stack: string[] } | null>(null);
  const [item, setItem] = useState<Received | null>(null);
  const [sendTo, setSendTo] = useState(false);
  const [pcSheet, setPcSheet] = useState<Pc | null>(null);
  const [pcText, setPcText] = useState<Pc | null>(null);
  const [whereSheet, setWhereSheet] = useState(false);
  const [queue, setQueue] = useState<QueueEntry[]>(listQueue());
  const [queueItem, setQueueItem] = useState<QueueEntry | null>(null);
  const [voiceTo, setVoiceTo] = useState<Peer | null>(null);
  const [playing, setPlaying] = useState("");
  const player = useRef<ReturnType<typeof createAudioPlayer> | null>(null);
  const stopPlayer = () => {
    try {
      player.current?.remove();
    } catch {}
    player.current = null;
    setPlaying("");
  };
  useEffect(() => stopPlayer, []);
  const playFile = (path: string) => {
    if (playing === path) return stopPlayer();
    stopPlayer();
    try {
      const p = createAudioPlayer({ uri: `file://${path}` });
      player.current = p;
      p.addListener("playbackStatusUpdate", (s: { didJustFinish?: boolean }) => {
        if (s.didJustFinish) stopPlayer();
      });
      p.play();
      setPlaying(path);
    } catch {
      setNote("Could not play that.");
    }
  };
  const sendVoice = async (peer: Peer, uri: string) => {
    setVoiceTo(null);
    const name = `Voice message ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }).replace(/[:\s]/g, "-")}.m4a`;
    setBusy("Sending your voice message…");
    const r = await sendFile(peer, { uri, name, size: await fileSizeOf(uri) });
    setBusy("");
    setBar(progress());
    setNote(r.ok ? `Voice message added to the send list for ${peer.name}.` : r.error ?? "Could not send it.");
    void removeFile(uri);
  };
  const sendContacts = async (peer: Peer) => {
    setPeerSheet(null);
    setBusy("Reading your contacts…");
    const c = await contactsVcf();
    if (!c.ok) {
      setBusy("");
      return setNote(c.error);
    }
    setBusy("Sending your contacts…");
    const r = await sendFile(peer, { uri: c.uri, name: c.name, size: c.size });
    setBusy("");
    setBar(progress());
    setNote(r.ok ? `Your contacts (${c.note}) are on the send list for ${peer.name}. There, open Received and choose Add to contacts.` : r.error ?? "Could not send them.");
    void removeFile(c.uri);
  };
  const sendClipboard = (peer: Peer | null, pc: Pc | null) => {
    const t = clipboardNow().trim();
    if (!t) return setNote("Nothing is copied yet. Copy something first, then tap this.");
    const isLink = /^https?:\/\/\S+$/i.test(t);
    if (peer) return void guard("Sending…", () => sendItem(peer, isLink ? "link" : "text", titleOf(t, "Copied text"), t), "Added to the send list.");
    if (pc) {
      sendToPc(isLink ? "link" : "text", titleOf(t, "Copied text"), t);
      setNote("Ready on your PC page, under From phone.");
    }
  };
  const [scanning, setScanning] = useState(false);
  const [pcAdd, setPcAdd] = useState<{ pin: string; url: string } | null>(null);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    setIfChanged(setCfg, getConfig());
    const r = await pullInbox();
    if (!alive.current) return;
    setIfChanged(setReceived, r.list);
    if (r.paired.length) {
      setCodeSheet(null);
      setNote(`${r.paired[0]} is now paired.`);
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    void refresh();
    const t = setInterval(() => {
      if (!calm()) return;
      void refresh();
      setIfChanged(setBar, progress());
      setIfChanged(setQueue, listQueue());
    }, 1500);
    return () => {
      alive.current = false;
      clearInterval(t);
    };
  }, [refresh]);
  useEffect(() => {
    if (pending) setSendTo(true);
  }, [pending]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (remotePeer) setRemotePeer(null);
      else if (picked.length) setPicked([]);
      else if (view) {
        if (view.stack.length) void openBrowse(view.peer, view.stack[view.stack.length - 1], view.stack.slice(0, -1));
        else setView(null);
      } else onClose();
      return true;
    });
    return () => sub.remove();
  });

  const supported = hasLink();
  // Online and battery of each device, refreshed every few seconds while this page is open and in front.
  const [, setLiveTick] = useState(0);
  useEffect(() => {
    let live = true;
    const run = async () => {
      if (AppState.currentState !== "active" || !calm()) return;
      const before = JSON.stringify(getConfig().peers);
      await pollPeers(getConfig().peers);
      if (live && JSON.stringify(getConfig().peers) !== before) setLiveTick((t) => t + 1);
    };
    void run();
    const t = setInterval(run, 6000);
    return () => { live = false; clearInterval(t); };
  }, []);
  const openBattery = () => {
    if (!openBatterySettings()) void Linking.sendIntent("android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS").catch(() => Linking.openSettings());
  };
  useEffect(() => {
    if (!peerSheet) return;
    let live = true;
    void hello(peerSheet).then((r) => {
      if (!live) return;
      setIsPcPeer(r.ok && /^windows/i.test(String(r.ver ?? "")) ? peerSheet.pid : "");
      const b = Number(r.bat);
      if (r.ok && Number.isFinite(b) && b >= 0) setBattery({ pid: peerSheet.pid, text: `Battery ${Math.round(b)}%${r.chg ? ", charging" : ""}` });
    });
    return () => {
      live = false;
    };
  }, [peerSheet]);
  useEffect(() => { setAuto(getAutoSend()); setTargets(getAutoTargets()); }, []);
  const [shareNotes, setShare] = useState(true);
  const [cmds, setCmds] = useState(false);
  useEffect(() => { void getShareNotes().then(setShare); void getCommands().then(setCmds); }, []);
  const [checkSheet, setCheckSheet] = useState(false);
  const [logSheet, setLogSheet] = useState(false);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [checks, setChecks] = useState<{ id: string; icon: keyof typeof MaterialIcons.glyphMap; label: string; hint: string; ok: boolean }[]>([]);
  const [checking, setChecking] = useState(false);
  const [testNote, setTestNote] = useState("");
  const [selfSteps, setSelfSteps] = useState<Array<{ t: string; ok: boolean; note: string }>>([]);
  const selfCheckOf = async (p: { pid: string; name: string }) => {
    setSelfSteps([]);
    setTestNote(`Checking everything with ${p.name}…`);
    const steps = await runSelfCheck(p);
    setSelfSteps(steps);
    const bad = steps.filter((x) => !x.ok).length;
    setTestNote(bad ? `${bad} thing${bad === 1 ? "" : "s"} to look at, shown below.` : "Everything passed. Files should go through.");
  };
  const runPcCmd = async (p: Peer, line: string) => {
    if (!line.trim()) return;
    setNote(`Asking ${p.name}…`);
    const r = await ask(p, { op: "command", text: line.trim().slice(0, 300) });
    setNote(r.ok ? `${p.name}: ${String(r.text ?? "Done.")}` : `${p.name}: ${r.error || "No answer."}`);
  };
  const refreshOne = async (p: { pid: string; name: string }) => {
    setNote(`Looking for ${p.name}…`);
    setTestNote(`Looking for ${p.name}…`);
    const r = await refreshPeer(p);
    const msg = r.state === "ok" ? `Connected to ${p.name} (${r.ms} ms${r.ver ? `, Diablo ${r.ver}` : ""}). Anything waiting is sent now.` : r.state === "key" ? `${p.name} is there, but the saved connection no longer works.` : `Could not find ${p.name}. Open Diablo there, on the same Wi-Fi or hotspot.${r.error ? ` (${r.error})` : ""}`;
    setNote(msg);
    setTestNote(msg);
    if (r.state === "ok") clearNeedsReconnect(p.pid);
    void refresh();
  };
  const testPeer = async (p: { pid: string; name: string }) => {
    setTestNote(`Sending a test file to ${p.name}…`);
    const r = await sendTestFile(p as never);
    setTestNote(r.ok ? `Test file arrived on ${p.name} in ${(r.ms / 1000).toFixed(1)} s. Files can be sent.` : `The test file did not arrive: ${r.error || "no reason given"}`);
  };
  const fetchWaiting = async (p?: { pid: string; name: string }) => {
    setTestNote(p ? `Asking ${p.name} for files waiting for this phone…` : "Asking your other phones for waiting files…");
    const r = await pullPending(p?.pid ?? "");
    setTestNote(r.ok ? (r.got ? `Got ${r.got} item${r.got === 1 ? "" : "s"} from the other phone. They are in your received files.` : "Nothing is waiting on the other phone.") : `Could not fetch: ${r.error || "the other phone did not answer"}`);
    if (r.got) void refresh();
  };
  const runCheck = async () => {
    setChecking(true);
    const rows: typeof checks = [];
    const net = networkInfo();
    rows.push({ id: "net", icon: "wifi", label: net.ips.length ? "On a network" : "Not on Wi-Fi or a hotspot", hint: net.ips.length ? net.ips.join(", ") : "Both phones must be on the same Wi-Fi, or one on the other's hotspot. Mobile data alone cannot reach the other phone.", ok: net.ips.length > 0 });
    const okBattery = batteryOk();
    rows.push({ id: "bat", icon: "battery-charging-full", label: okBattery ? "Allowed to run in the background" : "Android may pause Diablo", hint: okBattery ? "Battery is set to Unrestricted for Diablo" : `Tap here, choose Diablo, then Unrestricted.${/samsung/i.test(manufacturer()) ? " On Samsung also check Settings › Battery › Background usage limits and take Diablo out of Sleeping apps." : ""}`, ok: okBattery });
    rows.push({ id: "space", icon: "sd-storage", label: net.free >= 0 ? `${humanSize(net.free)} free on this phone` : "Free space unknown", hint: net.free >= 0 && net.free < 500 * 1048576 ? "Low: free some space so received files fit" : "Enough room to receive files", ok: net.free < 0 || net.free >= 500 * 1048576 });
    const peers = getConfig().peers;
    const results = await Promise.all(peers.map((p) => checkPeer(p)));
    peers.forEach((p, i) => {
      const r = results[i];
      rows.push({ id: p.pid, icon: "smartphone", label: r.ok ? `${p.name} is reachable` : `Cannot reach ${p.name}`, hint: r.ok ? `${r.ms} ms · Diablo ${r.ver || "(older version)"}${r.free >= 0 ? ` · ${humanSize(r.free)} free there` : ""}${r.free >= 0 && r.free < 500 * 1048576 ? " (low)" : ""}` : "Open Diablo on that phone, make sure it is on the same Wi-Fi or hotspot, and that its battery setting is Unrestricted. Some routers block phones from talking to each other; a hotspot from one of the phones always works.", ok: r.ok });
    });
    setChecks(rows);
    setChecking(false);
  };
  const onScanned = async (text: string) => {
    const sc = parseScan(text);
    if (!sc) return setNote("That QR code is not from Diablo.");
    setScanning(false);
    if (sc.kind === "pc") {
      const name = approvePc(sc.token);
      if (!name) return setNote("That code has expired. Refresh the page on the PC and scan again.");
      setPcAdd(null);
      stopPcPairing();
      setNote(`${name} is now connected. It will open by itself from now on.`);
      void refresh();
      return;
    }
    setBusy("Pairing…");
    const r = await joinPhone({ host: sc.host, port: sc.port, name: "Phone", pairing: true }, sc.code, cfg.name);
    setBusy("");
    setAddSheet(false);
    if (r.ok) {
      setCodeSheet(null);
      stopPairing();
      setNote(`Paired with ${String(r.name ?? "the other phone")}.`);
      void refresh();
    } else setNote(r.error ?? "Pairing failed. Ask the other phone to show a fresh code.");
  };
  const startPcAdd = () => {
    setAddSheet(false);
    const r = startPcPairing();
    if (!r) return setNote("This version cannot connect a PC.");
    const ip = nativeLink()?.localIp() ?? "";
    if (!ip) setNote("Connect to Wi-Fi first (or switch on your hotspot and join it from the PC).");
    nativeLink()?.pairingStart(r.pin);
    setPcAdd({ pin: r.pin, url: `http://${ip || "phone-address"}:${r.port}` });
  };
  const closePcAdd = () => {
    stopPcPairing();
    stopPairing();
    setPcAdd(null);
    void refresh();
  };
  const pickFilesForPc = async () => {
    setPcSheet(null);
    const res = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: false, multiple: true });
    if (res.canceled || !res.assets?.length) return;
    for (const a of res.assets) sendToPc("file", a.name, "", a.uri, a.size ?? 0);
    setNote(`${res.assets.length} file${res.assets.length === 1 ? "" : "s"} ready on your PC page, under From phone.`);
  };
  const sendPendingToPc = () => {
    if (!pending) return;
    setSendTo(false);
    const t = pending.text.trim();
    if (t) sendToPc(/^https?:\/\/\S+$/i.test(t) ? "link" : "text", titleOf(t, "Shared text"), t);
    for (const f of pending.files) sendToPc("file", f.rel ? `${f.rel}/${f.name}` : f.name, "", f.path, f.size);
    setNote("Ready on your PC page, under From phone.");
    onPendingDone?.();
  };
  const removePc = (pc: Pc) =>
    appAlert(`Disconnect ${pc.name}?`, "That computer will need the code again to reconnect.", [
      { text: "Cancel", style: "cancel" },
      { text: "Disconnect", style: "destructive", onPress: () => { nativeLink()?.removePc(pc.id); setPcSheet(null); void refresh(); } },
    ]);

  const guard = async (label: string, fn: () => Promise<{ ok: boolean; error?: string }>, okText: string) => {
    setBusy(label);
    const r = await fn();
    setBusy("");
    setBar(progress());
    setNote(r.ok ? okText : r.error ?? "That did not work.");
    return r.ok;
  };

  // Opened from the chat's phone strip or a voice phrase: go straight to the useful sheet.
  useEffect(() => {
    if (!start) return;
    const c = getConfig();
    const peer = c.peers[0];
    if (start === "ring" && peer) void guard("Ringing…", () => ringPhone(peer), `${peer.name} is ringing. It stops by itself after a minute.`);
    else if (start === "clipboard" && peer) sendClipboard(peer, null);
    else if (start === "voice" && peer) setVoiceTo(peer);
    else if (start === "add" || (!c.peers.length && !c.pcs.length)) setAddSheet(true);
    else if (c.peers.length === 1) setPeerSheet(peer);
    else if (!c.peers.length && c.pcs.length === 1) setPcSheet(c.pcs[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickFiles = async (peer: Peer) => {
    setPeerSheet(null);
    const res = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: false, multiple: true });
    if (res.canceled || !res.assets?.length) return;
    let sent = 0;
    for (const a of res.assets) {
      setBusy(`Preparing ${a.name}…`);
      const r = await sendFile(peer, { uri: a.uri, name: a.name, size: a.size ?? 0, mt: a.lastModified });
      if (!r.ok) {
        setBusy("");
        return setNote(r.error ?? `Could not add ${a.name}.`);
      }
      sent++;
    }
    setBusy("");
    setNote(`${sent} file${sent === 1 ? "" : "s"} added to the send list. They go to ${peer.name} as soon as it can be reached, even days later.`);
  };

  const sendPending = async (peer: Peer) => {
    if (!pending) return;
    setSendTo(false);
    const files = pending.files;
    const t = pending.text.trim();
    if (t) {
      const isLink = /^https?:\/\/\S+$/i.test(t);
      if (!(await guard("Sending…", () => sendItem(peer, isLink ? "link" : "text", titleOf(t, "Shared text"), t), "Added to the send list."))) return;
    }
    setBusy(files.length > PACK_OVER ? `Packing ${files.length} files into one zip…` : "");
    const list = await packFiles(files.map((f) => ({ uri: f.path, name: f.name, size: f.size, rel: f.rel, mt: f.mt })));
    for (const f of list) {
      setBusy(`Preparing ${f.name}… (${list.indexOf(f) + 1} of ${list.length})`);
      const r = await sendFile(peer, f);
      if (!r.ok) {
        setBusy("");
        setNote(r.error ?? `Could not send ${f.name}.`);
        return;
      }
    }
    setBusy("");
    setNote(`${list.length > 1 ? `${list.length} files are` : "That is"} on the send list. It goes to ${peer.name} as soon as that phone can be reached, even days later.`);
    onPendingDone?.();
  };

  const startShowCode = () => {
    setAddSheet(false);
    const code = startPairing();
    if (!code) return setNote("This version cannot pair phones.");
    setCodeSheet(code);
  };
  const closeCode = () => {
    stopPairing();
    setCodeSheet(null);
    void refresh();
  };
  const startFind = async () => {
    setAddSheet(false);
    setFindSheet(true);
    setNearby(null);
    setPickNear(null);
    setCodeIn("");
    setNearby((await findNearby()).filter((n) => n.pairing));
  };
  const join = async () => {
    if (!pickNear) return;
    setBusy("Pairing…");
    const r = await joinPhone(pickNear, codeIn, cfg.name);
    setBusy("");
    if (r.ok) {
      setFindSheet(false);
      setNote(`Paired with ${pickNear.name}.`);
      void refresh();
    } else setNote(r.error ?? "Pairing failed.");
  };

  const openBrowse = async (peer: Peer, path: string, stack: string[]) => {
    setPeerSheet(null);
    setBusy("Looking in the other phone…");
    const r = await browse(peer, path);
    setBusy("");
    if (!r.ok) return setNote(r.error ?? "Could not open that.");
    setView({ peer, path: r.path, entries: r.entries, stack });
  };
  const download = async (peer: Peer, e: Entry) => {
    setBusy(`Getting ${e.n}…`);
    const r = await fetchFile(peer, e);
    setBusy("");
    setBar(progress());
    setNote(r.ok ? `Saved ${e.n} in Downloads › Diablo Link.` : (r.error as string) ?? "Could not get that file.");
  };

  const downloadPicked = async (peer: Peer, entries: Entry[]) => {
    const chosen = entries.filter((e) => !e.d && picked.includes(e.p));
    setPicked([]);
    let ok = 0;
    let err = "";
    for (let i = 0; i < chosen.length; i++) {
      setBusy(`Getting ${chosen[i].n} (${i + 1} of ${chosen.length})…`);
      const r = await fetchFile(peer, chosen[i]);
      if (!r.ok) {
        err = (r.error as string) ?? `Could not get ${chosen[i].n}.`;
        break;
      }
      ok++;
    }
    setBusy("");
    setBar(progress());
    setNote(err ? `${err} ${ok} of ${chosen.length} saved.` : `Saved ${ok} file${ok === 1 ? "" : "s"} in Downloads › Diablo Link.`);
  };

  const downloadFolder = async (peer: Peer, path: string) => {
    setBusy("Copying the folder…");
    const r = await fetchFolder(peer, { n: fileNameOf(path) || "Folder", d: true, s: 0, p: path }, (n, c) => setBusy(`Copying ${n} (${c + 1})…`));
    setBusy("");
    setBar(progress());
    setNote(r.ok ? `Copied ${r.files} file${r.files === 1 ? "" : "s"} into Downloads › Diablo Link.` : `${r.error ?? "Could not copy the folder."} ${r.files} copied so far.`);
  };
  const saveAsNote = async (r: Received) => {
    await addNote(kv, r.text || r.title, r.title || titleOf(r.text));
    markDone(r, "Saved as a note.");
  };
  const saveAsTask = async (r: Received) => {
    await addTask(kv, (r.title || titleOf(r.text, "Task")).slice(0, 160), undefined, { source: "user" });
    void import("@/lib/reminders").then((m) => m.rescheduleReminders(kv));
    markDone(r, "Added as a task.");
  };
  const markDone = (r: Received, msg: string) => {
    const next = received.map((x) => (x.id === r.id ? { ...x, done: true } : x));
    setReceived(next);
    void saveReceived(next);
    setItem(null);
    setNote(msg);
  };
  const dropItem = (r: Received) => {
    const next = received.filter((x) => x.id !== r.id);
    setReceived(next);
    void saveReceived(next);
    setItem(null);
  };
  const unpair = (p: Peer) =>
    appAlert(`Unpair ${p.name}?`, "Both phones keep their own data. You can pair again later.", [
      { text: "Cancel", style: "cancel" },
      { text: "Unpair", style: "destructive", onPress: () => { nativeLink()?.removePeer(p.pid); setPeerSheet(null); void refresh(); } },
    ]);

  const pct = percent(bar.done, bar.total);

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.backdrop} />
      <View style={styles.panel}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={picked.length ? () => setPicked([]) : view ? () => (view.stack.length ? void openBrowse(view.peer, view.stack[view.stack.length - 1], view.stack.slice(0, -1)) : setView(null)) : onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <Text numberOfLines={1} style={styles.title}>{view ? view.path ? fileNameOf(view.path) : view.peer.name : "Devices"}</Text>
          {view ? <RefreshButton onPress={() => openBrowse(view.peer, view.path, view.stack)} /> : <RefreshButton onPress={refresh} />}
        </View>

        {!supported ? <Text style={styles.empty}>This version cannot share between phones yet. Install the newest build.</Text> : null}

        {busy || (bar.active && bar.total > 0) ? (
          <View style={styles.progress}>
            <Text numberOfLines={1} style={styles.hint}>{busy || bar.name}{bar.active && bar.total ? ` · ${humanSize(bar.done)} of ${humanSize(bar.total)}` : ""}{speed ? ` · ${speed}` : ""}</Text>
            {bar.active && bar.total ? (
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${pct}%` }]} />
              </View>
            ) : null}
          </View>
        ) : null}
        {note ? <Text style={styles.hint}>{note}</Text> : null}

        {view ? (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 36 }}>
            {view.path ? (
              <Pressable accessibilityRole="button" onPress={() => void downloadFolder(view.peer, view.path)} style={styles.row}>
                <MaterialIcons name="download" size={24} color="#A31621" />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={styles.value}>Get this whole folder</Text>
                  <Text style={styles.tiny}>Copies everything inside it</Text>
                </View>
              </Pressable>
            ) : null}
            {picked.length ? (
              <Pressable accessibilityRole="button" onPress={() => void downloadPicked(view.peer, view.entries)} style={styles.row}>
                <MaterialIcons name="download" size={24} color="#A31621" />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={styles.value}>{`Get ${picked.length} file${picked.length === 1 ? "" : "s"}`}</Text>
                  <Text style={styles.tiny}>Back clears the ticks</Text>
                </View>
              </Pressable>
            ) : null}
            {view.entries.length === 0 ? <Text style={styles.empty}>{view.path ? "This folder is empty." : "No folders are shared on that phone. Open Share folders there and switch some on."}</Text> : null}
            {view.entries.map((e) => (
              <Pressable
                key={e.p}
                accessibilityRole="button"
                accessibilityState={{ selected: picked.includes(e.p) }}
                onLongPress={() => !e.d && setPicked((p) => (p.includes(e.p) ? p.filter((x) => x !== e.p) : [...p, e.p]))}
                onPress={() => (e.d ? void openBrowse(view.peer, e.p, [...view.stack, view.path]) : picked.length ? setPicked((p) => (p.includes(e.p) ? p.filter((x) => x !== e.p) : [...p, e.p])) : void download(view.peer, e))}
                style={styles.row}
              >
                <MaterialIcons name={e.d ? "folder" : picked.includes(e.p) ? "check-circle" : picked.length ? "radio-button-unchecked" : "insert-drive-file"} size={24} color={e.d ? "#A31621" : picked.includes(e.p) ? "#A31621" : "#77736D"} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={styles.value}>{e.n}</Text>
                  {!e.d ? <Text style={styles.tiny}>{humanSize(e.s)} · {picked.length ? "tap to tick" : "tap to get, hold to pick several"}</Text> : null}
                </View>
              </Pressable>
            ))}
          </ScrollView>
        ) : (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 36 }}>
            <SheetGroup title="This phone">
              <SheetRow icon="smartphone" label={cfg.name} hint="Tap to rename" onPress={() => { setNameIn(cfg.name); setMyName(true); }} />
              {cfg.peers.length + cfg.pcs.length && !cfg.on ? (
                <SheetRow icon="wifi-off" label="Connection is off" hint="You turned it off. Tap to switch it back on." onPress={() => { nativeLink()?.start(); setCfg({ ...cfg, on: true }); }} />
              ) : (
                <SheetRow icon="wifi-tethering" label={cfg.peers.length + cfg.pcs.length ? "Always connected" : "Not connected yet"} hint={cfg.peers.length + cfg.pcs.length ? "Stays connected on its own, even after a restart. A small silent notification keeps it alive." : "Add a phone or a PC below"} />
              )}
              {cfg.peers.length + cfg.pcs.length ? <SheetRow icon="battery-charging-full" label={batteryOk() ? "Battery: Unrestricted" : "Battery: tap to allow Diablo"} hint={batteryOk() ? "Android will not pause the connection" : "Choose Diablo, then Unrestricted, so Android never pauses the connection"} onPress={openBattery} /> : null}
              {cfg.peers.length ? <SheetRow icon={shareNotes ? "check-box" : "check-box-outline-blank"} label="Let my computer see notes, tasks and alarms" hint={shareNotes ? "On. Locked, private and archived notes are never shared" : "Off. Computers see nothing and cannot change anything"} onPress={() => { const v = !shareNotes; setShare(v); void setShareNotes(v); }} /> : null}
              {cfg.peers.length ? <SheetRow icon={cmds ? "check-box" : "check-box-outline-blank"} label="Let my computer give simple commands" hint={cmds ? "On. It can make this phone say something or open an app, only while Diablo is open" : "Off. Your computer cannot control this phone"} onPress={() => { const v = !cmds; setCmds(v); void setCommands(v); }} /> : null}
              {cfg.peers.length ? <SheetRow icon="photo-camera" label="Send new pictures automatically" hint={auto === "off" ? "Off. Screenshots are only offered" : auto === "shots" ? "New screenshots go to your other phone" : "Screenshots and camera photos go to your other phone"} onPress={() => setAutoSheet(true)} /> : null}
              {cfg.peers.length ? <SheetRow icon="download" label="Get pending files" hint="Fetch what your other phone could not send here" onPress={() => { setCheckSheet(true); void fetchWaiting(); }} /> : null}
              {cfg.peers.length + cfg.pcs.length ? <SheetRow icon="network-check" label="Connection check" hint="Network, background, space and whether the other phone answers" onPress={() => { setCheckSheet(true); void runCheck(); }} /> : null}
              {cfg.peers.length + cfg.pcs.length ? <SheetRow icon="history" label="Send log" hint="What was sent and received, and what went wrong" onPress={() => { setLog(sendLog(100)); setLogSheet(true); }} /> : null}
              <SheetRow icon="folder-special" label="Where received files go" hint={cfg.sort ? "Pictures, Movies and Music get their own Diablo Link folders; the rest go to Downloads" : "Everything goes to Downloads › Diablo Link"} onPress={() => setWhereSheet(true)} />
              <SheetRow icon="folder-shared" label="Share folders" hint={cfg.roots.length ? `${cfg.roots.length} folder${cfg.roots.length === 1 ? "" : "s"} can be looked in` : "None: your other phone cannot look in this one"} onPress={() => setFolders(true)} />
            </SheetGroup>

            <DevicesExtras hasDevices={cfg.peers.length + cfg.pcs.length > 0} />

            {queue.length ? (
              <SheetGroup title="Waiting to send">
                <SheetRow icon="refresh" label="Try all now" hint="Looks for your other phone again and sends straight away" onPress={() => { retryQueued(""); setNote("Trying now…"); setTimeout(() => setQueue(listQueue()), 1500); }} />
                {queue.map((q) => {
                  const who = cfg.peers.find((p) => p.pid === q.pid)?.name ?? "the other phone";
                  const live = q.state === "sending" && bar.active && bar.total > 0 ? ` ${percent(bar.done, bar.total)}%` : "";
                  return <SheetRow key={q.id} icon={q.state === "failed" ? "error-outline" : q.state === "sending" ? "sync" : "schedule"} label={q.title || "Item"} hint={queueLine(q, who) + live} onPress={() => setQueueItem(q)} />;
                })}
              </SheetGroup>
            ) : null}

            <SheetGroup title="Your phones">
              {cfg.peers.map((p) => (
                <SheetRow key={p.pid} icon={needsReconnect(p.pid) ? "sync-problem" : "smartphone"} label={p.name} hint={needsReconnect(p.pid) ? "Needs reconnecting. Tap to fix it" : liveText(peerLive(p.pid)) ?? "Tap to send, ring or look in its files"} onPress={() => setPeerSheet(p)} />
              ))}
              <SheetRow icon="add" label="Add a phone" hint="Both phones need Diablo, on the same Wi-Fi" onPress={() => setAddSheet(true)} />
            </SheetGroup>

            {cfg.peers.length ? (
              <SheetGroup title="Screenshots">
                <SheetRow icon="photo-camera" label="Send new screenshots automatically" hint={autoLabel(auto, targets, cfg.peers)} onPress={() => setAutoSheet(true)} />
              </SheetGroup>
            ) : null}

            <SheetGroup title="Your PCs">
              {cfg.pcs.map((c) => (
                <SheetRow key={c.id} icon="computer" label={c.name} hint="Tap to send things or disconnect" onPress={() => setPcSheet(c)} />
              ))}
              <SheetRow icon="add" label="Add a PC" hint="Diablo for Windows, or any PC browser" onPress={startPcAdd} />
            </SheetGroup>

            {received.length ? (
              <SheetGroup title="Received">
                {(showOlder ? received : received.slice(0, 30)).map((r) => (
                  <SheetRow key={r.id} icon={ICON[r.kind]} label={r.title || LABEL[r.kind]} hint={`${whenLine(r.ts)}${r.done ? " · done" : ""}`} onPress={() => setItem(r)} />
                ))}
                {!showOlder && received.length > 30 ? <SheetRow icon="expand-more" label={`Older (${received.length - 30})`} onPress={() => setShowOlder(true)} /> : null}
              </SheetGroup>
            ) : null}
            <Text style={styles.hint}>Only phones you paired can connect, everything is encrypted, and nothing goes through the internet.</Text>
          </ScrollView>
        )}
      </View>

      <Sheet visible={autoSheet} title="Send new pictures automatically" onClose={() => setAutoSheet(false)}>
        <SheetGroup>
          {([["off", "Off", "Diablo only offers to send a new screenshot"], ["shots", "Screenshots", "Sent without asking, using the send list"], ["all", "Screenshots and camera photos", "Uses more data on the other phone and more battery"]] as const).map(([id, label, hint]) => (
            <SheetRow key={id} icon={auto === id ? "radio-button-checked" : "radio-button-unchecked"} label={label} hint={hint} onPress={() => {
              setAuto(id);
              setAutoSend(id);
              setAutoSheet(false);
              if (id !== "off" && targets === null) {
                const all = cfg.peers.map((p) => p.pid);
                setTargets(all);
                setAutoTargets(all); // devices paired later are not included until you tick them
                if (cfg.peers.length > 1) setTargetSheet(true);
              }
            }} />
          ))}
          {auto !== "off" && cfg.peers.length ? <SheetRow icon="devices" label="Send them to" hint={autoLabel(auto, targets, cfg.peers).split("→ ")[1]} onPress={() => { setAutoSheet(false); setTargetSheet(true); }} /> : null}
        </SheetGroup>
      </Sheet>
      <Sheet visible={targetSheet} title="Send screenshots to" onClose={() => setTargetSheet(false)}>
        <SheetGroup>
          {cfg.peers.map((p) => {
            const on = (targets ?? cfg.peers.map((x) => x.pid)).includes(p.pid);
            return <SheetRow key={p.pid} icon={on ? "check-box" : "check-box-outline-blank"} label={p.name} onPress={() => { const next = toggleTarget(targets, cfg.peers, p.pid); setTargets(next); setAutoTargets(next); }} />;
          })}
        </SheetGroup>
        <Text style={styles.hint}>Only ticked devices get new screenshots. A device you pair later stays unticked until you tick it.</Text>
      </Sheet>

      <Sheet visible={!!peerSheet} title={peerSheet?.name ?? ""} onClose={() => setPeerSheet(null)}>
        {peerSheet ? (
          <>
            <SheetGroup>
              {needsReconnect(peerSheet.pid) ? (
                needsReconnect(peerSheet.pid)?.pc ? (
                  <SheetRow icon="sync-problem" label="Remove and add again" hint="The saved connection stopped working. Remove it, then add the PC with its code. Waiting files stay" onPress={() => { const p = peerSheet; nativeLink()?.removePeer(p.pid); clearNeedsReconnect(p.pid); setPeerSheet(null); void refresh(); setAddSheet(true); }} />
                ) : (
                  <SheetRow icon="sync-problem" label="Reconnect" hint="The saved connection stopped working. Both phones show the same code. Waiting files stay" onPress={() => { const p = peerSheet; setPeerSheet(null); void runReconnect(p.pid, p.name, setNote); }} />
                )
              ) : null}
              {isPcPeer === peerSheet.pid ? <SheetRow icon="mouse" label="Mouse, keyboard and screen" hint="Use this phone as a touchpad, keyboard and remote. Needs “Let my phones use this PC’s mouse and keyboard” on the PC" onPress={() => { setRemotePeer(peerSheet); setPeerSheet(null); }} /> : null}
              {isPcPeer === peerSheet.pid ? <SheetRow icon="settings-remote" label="Control this PC" hint="Lock, volume, open things. Needs “Let my phones control this PC” on the PC" onPress={() => { setPcCmd(peerSheet); setCmdText(""); setPeerSheet(null); }} /> : null}
              {battery && battery.pid === peerSheet.pid ? <SheetRow icon="battery-std" label={battery.text} hint="Of that phone, right now" /> : null}
              <SheetRow icon="upload-file" label="Send files" hint="Any size, any type" onPress={() => void pickFiles(peerSheet)} />
              <SheetRow icon="edit" label="Send a note, link or text" onPress={() => { setTextSheet(peerSheet); setText(""); setPeerSheet(null); }} />
              <SheetRow icon="mic" label="Voice message" hint="Record and send" onPress={() => { setVoiceTo(peerSheet); setPeerSheet(null); }} />
              <SheetRow icon="content-paste" label="Send what I copied" hint="Copy something first, then tap" onPress={() => { const p = peerSheet; setPeerSheet(null); sendClipboard(p, null); }} />
              <SheetRow icon="contacts" label="Send my contacts" hint="As one file the other phone can add" onPress={() => void sendContacts(peerSheet)} />
              <SheetRow icon="folder-open" label="Look in its files" hint="Only folders shared on that phone" onPress={() => void openBrowse(peerSheet, "", [])} />
              <SheetRow icon="notifications-active" label="Find that phone" hint="Rings it loudly, even on silent" onPress={() => { const p = peerSheet; setPeerSheet(null); void guard("Ringing…", () => ringPhone(p), `${p.name} is ringing. It stops by itself after a minute.`); }} />
            </SheetGroup>
            <SheetGroup>
              <SheetRow icon="sync" label="Refresh connection" hint="Looks for the phone again and keeps everything" onPress={() => { const p = peerSheet; setPeerSheet(null); void refreshOne(p); }} />
              <SheetRow icon="vpn-key" label="Reconnect with a code" hint="If it stopped working after a reinstall. Both phones show the same code" onPress={() => { const p = peerSheet; setPeerSheet(null); void runReconnect(p.pid, p.name, setNote); }} />
              <SheetRow icon="edit" label="Rename" hint="Your own name for it. Only you see it." onPress={() => { setNameIn(peerSheet.nick ?? ""); setRename(peerSheet); setPeerSheet(null); }} />
              <SheetRow icon="link-off" label="Unpair" danger onPress={() => unpair(peerSheet)} />
            </SheetGroup>
          </>
        ) : null}
      </Sheet>

      <Sheet visible={sendTo} title="Send to which phone?" onClose={() => { setSendTo(false); onPendingDone?.(); }}>
        <SheetGroup>
          {cfg.peers.map((p) => (
            <SheetRow key={p.pid} icon="smartphone" label={p.name} onPress={() => void sendPending(p)} />
          ))}
          {cfg.pcs.map((c) => (
            <SheetRow key={c.id} icon="computer" label={c.name} hint="Shows on its web page" onPress={sendPendingToPc} />
          ))}
          {cfg.peers.length === 0 && cfg.pcs.length === 0 ? <SheetRow icon="add" label="Add a phone first" onPress={() => { setSendTo(false); setAddSheet(true); }} /> : null}
        </SheetGroup>
      </Sheet>

      <Sheet visible={addSheet && !scanning} title="Add a phone" onClose={() => setAddSheet(false)}>
        <Text style={styles.hint}>Open Diablo on both phones, on the same Wi-Fi (or one phone's hotspot). On the first phone choose “Show a code”. On the other choose “Enter a code”.</Text>
        <SheetGroup>
          <SheetRow icon="qr-code-scanner" label="Scan a QR code" hint="Scan the code on the other phone's screen" onPress={() => setScanning(true)} />
          <SheetRow icon="pin" label="Show a code" hint="Shows a QR code and a code for three minutes" onPress={startShowCode} />
          <SheetRow icon="keyboard" label="Enter a code" hint="Find the phone that is showing one" onPress={() => void startFind()} />
        </SheetGroup>
      </Sheet>

      <Sheet visible={codeSheet !== null} title="Your code" onClose={closeCode}>
        <Text style={styles.code}>{formatCode(codeSheet ?? "")}</Text>
        {codeSheet ? <QrCode text={phoneQrText(nativeLink()?.localIp() ?? "", receiving().port || 8765, codeSheet)} /> : null}
        <Text style={styles.hint}>On your other phone, open Diablo → Devices → Add a phone → Scan a QR code and point it here. No camera? Choose Enter a code instead and type the code below. It works for three minutes, for one phone.</Text>
      </Sheet>

      <Sheet visible={findSheet} title="Enter a code" onClose={() => setFindSheet(false)} maxHeight="88%">
        {nearby === null ? <Text style={styles.hint}>Looking for a phone that is showing a code…</Text> : null}
        {nearby && nearby.length === 0 ? <Text style={styles.hint}>No phone found. On the other phone choose “Show a code”, then try again. Both must be on the same Wi-Fi.</Text> : null}
        {nearby && nearby.length > 0 ? (
          <SheetGroup title="Phones showing a code">
            {nearby.map((n) => (
              <SheetRow key={n.host} icon="smartphone" label={n.name} selected={pickNear?.host === n.host} onPress={() => setPickNear(n)} />
            ))}
          </SheetGroup>
        ) : null}
        {pickNear ? (
          <>
            <TextInput value={codeIn} onChangeText={(t) => setCodeIn(formatCode(t))} placeholder="Code, like K7M2-9QPX" placeholderTextColor="#A19D96" autoCapitalize="characters" autoCorrect={false} style={styles.codeInput} />
            <Pressable accessibilityRole="button" disabled={!isValidCode(codeIn)} onPress={() => void join()} style={[styles.primary, !isValidCode(codeIn) && { opacity: 0.4 }]}>
              <Text style={styles.primaryText}>Pair</Text>
            </Pressable>
          </>
        ) : null}
        <Pressable accessibilityRole="button" onPress={() => void startFind()} style={styles.secondary}>
          <Text style={styles.secondaryText}>Search again</Text>
        </Pressable>
      </Sheet>

      <Sheet visible={!!voiceTo} title={`Voice message to ${voiceTo?.name ?? ""}`} onClose={() => setVoiceTo(null)}>
        {voiceTo ? <VoiceRecorder onDone={(uri) => void sendVoice(voiceTo, uri)} onCancel={() => setVoiceTo(null)} /> : null}
      </Sheet>

      <Sheet visible={!!pcCmd} title={`Control ${pcCmd?.name ?? "PC"}`} onClose={() => setPcCmd(null)} maxHeight="80%">
        <SheetGroup>
          {([["lock", "Lock the PC", "lock the pc"], ["volume-up", "Volume up", "volume up"], ["volume-down", "Volume down", "volume down"], ["volume-off", "Mute or unmute", "mute"], ["folder-open", "Open Downloads", "open downloads"], ["bedtime", "Sleep", "sleep"], ["power-settings-new", "Shut down", "shut down"]] as const).map(([ic, lb, cm]) => (
            <SheetRow key={cm} icon={ic} label={lb} hint={cm === "sleep" || cm === "shut down" ? "Asks on the PC first" : undefined} onPress={() => { const p = pcCmd; if (!p) return; setPcCmd(null); void runPcCmd(p, cm); }} />
          ))}
        </SheetGroup>
        <TextInput value={cmdText} onChangeText={setCmdText} placeholder="Or type: open notepad, find invoice…" placeholderTextColor="#A19D96" autoCapitalize="none" style={[styles.codeInput, { letterSpacing: 0 }]} />
        <SheetGroup>
          <SheetRow icon="send" label="Run it" disabled={!cmdText.trim()} onPress={() => { const p = pcCmd; if (!p) return; setPcCmd(null); void runPcCmd(p, cmdText); }} />
        </SheetGroup>
      </Sheet>

      <Sheet visible={!!textSheet} title={`Send to ${textSheet?.name ?? ""}`} onClose={() => setTextSheet(null)} maxHeight="80%">
        <TextInput value={text} onChangeText={setText} multiline placeholder="Write or paste a note, link or text" placeholderTextColor="#A19D96" style={[styles.codeInput, { minHeight: 110, textAlignVertical: "top", letterSpacing: 0 }]} />
        <SheetGroup>
          <SheetRow icon="description" label="Send as a note" disabled={!text.trim()} onPress={() => { const p = textSheet; if (!p) return; setTextSheet(null); void guard("Sending…", () => sendItem(p, "note", titleOf(text), text), "Added to the send list as a note."); }} />
          <SheetRow icon="check-circle-outline" label="Send as a task" disabled={!text.trim()} onPress={() => { const p = textSheet; if (!p) return; setTextSheet(null); void guard("Sending…", () => sendItem(p, "task", titleOf(text, "Task"), text), "Added to the send list as a task."); }} />
          <SheetRow icon="send" label="Send as plain text" disabled={!text.trim()} onPress={() => { const p = textSheet; if (!p) return; setTextSheet(null); void guard("Sending…", () => sendItem(p, /^https?:\/\/\S+$/i.test(text.trim()) ? "link" : "text", titleOf(text), text), "Added to the send list."); }} />
        </SheetGroup>
      </Sheet>

      <Sheet visible={!!pcSheet} title={pcSheet?.name ?? ""} onClose={() => setPcSheet(null)}>
        {pcSheet ? (
          <>
            <SheetGroup>
              <SheetRow icon="upload-file" label="Send files to the PC" hint="They appear on its page under From phone" onPress={() => void pickFilesForPc()} />
              <SheetRow icon="content-paste" label="Send what I copied" hint="Copy something first, then tap" onPress={() => { const c = pcSheet; setPcSheet(null); sendClipboard(null, c); }} />
              <SheetRow icon="edit" label="Send a note or link" onPress={() => { setPcText(pcSheet); setText(""); setPcSheet(null); }} />
              <SheetRow icon="link-off" label="Disconnect" danger onPress={() => removePc(pcSheet)} />
            </SheetGroup>
          </>
        ) : null}
      </Sheet>

      <Sheet visible={!!pcText} title="Send to the PC" onClose={() => setPcText(null)} maxHeight="80%">
        <TextInput value={text} onChangeText={setText} multiline placeholder="Type or paste here" placeholderTextColor="#A19D96" style={[styles.codeInput, { minHeight: 110, textAlignVertical: "top", letterSpacing: 0 }]} />
        <SheetGroup>
          <SheetRow icon="send" label="Send" disabled={!text.trim()} onPress={() => { const t = text.trim(); setPcText(null); sendToPc(/^https?:\/\/\S+$/i.test(t) ? "link" : "text", titleOf(t), t); setNote("Ready on your PC page, under From phone."); }} />
        </SheetGroup>
      </Sheet>

      <Sheet visible={!!pcAdd && !scanning} title="Add a PC" onClose={closePcAdd}>
        <Text style={styles.hint}>Using Diablo for Windows? Open the app, tap Add a phone, and type this code. It works for three minutes.</Text>
        <Text style={styles.code}>{formatPin(pcAdd?.pin ?? "")}</Text>
        <Text style={styles.hint}>Or use any browser: join the same Wi-Fi (or this phone's hotspot) and open this address. The page shows a QR code, or you can type the same code there.</Text>
        <Text selectable style={styles.addr}>{pcAdd?.url ?? ""}</Text>
        <SheetGroup>
          <SheetRow icon="qr-code-scanner" label="Scan to connect" hint="Point this phone at the QR code on the PC page" onPress={() => setScanning(true)} />
        </SheetGroup>
        <Text style={styles.hint}>After the first time the PC browser just opens the same address, no code. Tip: bookmark it.</Text>
      </Sheet>

      <Sheet visible={!!queueItem} title={queueItem?.title ?? ""} onClose={() => setQueueItem(null)}>
        {queueItem ? (
          <SheetGroup>
            <SheetRow icon="refresh" label="Try again now" onPress={() => { retryQueued(queueItem.id); setQueueItem(null); setQueue(listQueue()); }} />
            {cfg.peers.find((p) => p.pid === queueItem.pid) ? <SheetRow icon="sync" label="Refresh connection" hint="Look for the phone again, keeping the saved key" onPress={() => { const p = cfg.peers.find((x) => x.pid === queueItem.pid); setQueueItem(null); if (p) void refreshOne(p); }} /> : null}
            <SheetRow icon="close" label="Remove from the list" danger onPress={() => { removeQueued(queueItem.id); setQueueItem(null); setQueue(listQueue()); }} />
          </SheetGroup>
        ) : null}
      </Sheet>

      <Sheet visible={checkSheet} title="Connection check" onClose={() => setCheckSheet(false)} maxHeight="88%">
        <SheetGroup>
          {checking && !checks.length ? <SheetRow icon="hourglass-empty" label="Checking…" hint="This takes a few seconds" /> : null}
          {checks.map((c) => <SheetRow key={c.id} icon={c.ok ? "check-circle" : "error-outline"} label={c.label} hint={c.hint} onPress={c.id === "bat" && !c.ok ? openBattery : undefined} />)}
        </SheetGroup>
        <SheetGroup>
          {getConfig().peers.map((p) => <SheetRow key={`t${p.pid}`} icon="science" label={`Send a test file to ${p.name}`} hint="A tiny file, sent right now, to see whether files really get through" onPress={() => void testPeer(p)} />)}
          {getConfig().peers.map((p) => <SheetRow key={`r${p.pid}`} icon="sync" label={`Refresh connection to ${p.name}`} hint="Looks for it again on this network and keeps the saved key" onPress={() => void refreshOne(p)} />)}
          {getConfig().peers.map((p) => <SheetRow key={`g${p.pid}`} icon="download" label={`Get files waiting on ${p.name}`} hint={`This phone fetches anything ${p.name} could not push to it`} onPress={() => void fetchWaiting(p)} />)}
          {getConfig().peers.map((p) => <SheetRow key={`s${p.pid}`} icon="fact-check" label={`Self-check with ${p.name}`} hint="Tests every step a file needs, one by one" onPress={() => void selfCheckOf(p)} />)}
          {testNote ? <SheetRow icon="info-outline" label={testNote} /> : null}
          {selfSteps.map((x, i) => <SheetRow key={`st${i}`} icon={x.ok ? "check-circle" : "error-outline"} label={x.t} hint={x.note || undefined} />)}
          <SheetRow icon="refresh" label="Check again" onPress={() => void runCheck()} />
        </SheetGroup>
      </Sheet>

      <Sheet visible={logSheet} title="Send log" onClose={() => setLogSheet(false)} maxHeight="88%">
        {log.length ? (
          <SheetGroup>
            {log.map((e, i) => <SheetRow key={`${e.ts}-${i}`} icon={e.kind === "failed" ? "error-outline" : e.kind === "received" ? "download" : e.kind === "waiting" ? "schedule" : e.kind === "problem" ? "report-problem" : "upload"} label={e.name || "Item"} hint={e.kind === "problem" ? `Something went wrong · ${whenLine(e.ts)}${e.note ? ` · ${e.note}` : ""}` : `${e.kind === "received" ? "Received from" : e.kind === "sent" ? "Sent to" : e.kind === "queued" ? "Queued for" : e.kind === "waiting" ? "Waiting for" : "Failed to"} ${e.peer || "the other phone"} · ${whenLine(e.ts)}${e.note ? ` · ${e.note}` : ""}`} />)}
          </SheetGroup>
        ) : <Text style={styles.hint}>Nothing yet. Files you send or receive will be listed here.</Text>}
        {log.length ? <SheetGroup><SheetRow icon="delete-outline" label="Clear the log" onPress={() => { clearSendLog(); setLog([]); }} /></SheetGroup> : null}
      </Sheet>

      <Sheet visible={whereSheet} title="Where received files go" onClose={() => setWhereSheet(false)}>
        <SheetGroup>
          <SheetRow icon="auto-awesome-motion" label="Sorted folders" hint="Pictures › Diablo Link, Movies › Diablo Link, Music › Diablo Link, and Downloads › Diablo Link for the rest. They show up in Gallery and your music player." selected={cfg.sort} onPress={() => { setSort(true); setCfg({ ...cfg, sort: true }); setWhereSheet(false); }} />
          <SheetRow icon="folder" label="Everything in one folder" hint="Downloads › Diablo Link" selected={!cfg.sort} onPress={() => { setSort(false); setCfg({ ...cfg, sort: false }); setWhereSheet(false); }} />
        </SheetGroup>
      </Sheet>

      <Sheet visible={folders} title="Share folders" onClose={() => setFolders(false)}>
        <Text style={styles.hint}>Your paired phone can look in and copy files from the folders you switch on. Everything else stays private. Switch all off to share nothing.</Text>
        <SheetGroup>
          {SHARE_CHOICES.map((c) => (
            <SheetRow key={c.id} icon="folder" label={c.label} right={<Switch value={isShared(cfg.roots, c.id)} onValueChange={(v) => { const next = toggleShared(cfg.roots, c.id, v); nativeLink()?.setRoots(JSON.stringify(next)); setCfg({ ...cfg, roots: next }); }} />} />
          ))}
        </SheetGroup>
      </Sheet>

      <Sheet visible={!!rename || myName} title={myName ? "Name of this phone" : "Rename"} onClose={() => { setRename(null); setMyName(false); }}>
        {!myName && rename?.owner && rename.owner !== nameIn ? <Text style={styles.hint}>Its owner calls it “{rename.owner}”. Leave this empty to use that name.</Text> : null}
        {myName ? <Text style={styles.hint}>Your other devices see this name when they connect.</Text> : null}
        <TextInput value={nameIn} onChangeText={setNameIn} placeholder="Name" placeholderTextColor="#A19D96" style={styles.codeInput} />
        <Pressable accessibilityRole="button" disabled={myName && !nameIn.trim()} onPress={() => { if (myName) nativeLink()?.setName(nameIn); else if (rename) void setNickname(rename.pid, nameIn); setRename(null); setMyName(false); void refresh(); }} style={[styles.primary, myName && !nameIn.trim() && { opacity: 0.4 }]}>
          <Text style={styles.primaryText}>Save</Text>
        </Pressable>
      </Sheet>

      <Sheet visible={!!item} title={item ? item.title || LABEL[item.kind] : ""} onClose={() => { stopPlayer(); setItem(null); }} maxHeight="80%">
        {item ? (
          <>
            {item.text ? <Text style={styles.preview} numberOfLines={10}>{item.text}</Text> : null}
            {item.ts ? <Text style={styles.hint}>{LABEL[item.kind]}{item.from ? ` from ${item.from}` : ""} · {whenLine(item.ts)}</Text> : null}
            {item.kind === "file" ? <Text style={styles.hint}>{humanSize(item.size)} · saved at {item.path.replace("/storage/emulated/0/", "")}</Text> : null}
            <SheetGroup>
              {item.kind === "note" || item.kind === "text" || item.kind === "clip" || item.kind === "link" ? <SheetRow icon="description" label="Save as a note" onPress={() => void saveAsNote(item)} /> : null}
              {item.kind === "task" || item.kind === "text" ? <SheetRow icon="check-circle-outline" label="Add as a task" onPress={() => void saveAsTask(item)} /> : null}
              {item.kind === "file" && item.path ? <SheetRow icon="open-in-new" label="Open" hint="In the right app for this file" onPress={() => { const r = openWithApp(item.path, false); if (!r.ok) setNote(r.error ?? "No app on this phone can open that file."); }} /> : null}
              {item.kind === "file" && item.path ? <SheetRow icon="share" label="Share" hint="To another app" onPress={() => { const r = openWithApp(item.path, true); if (!r.ok) setNote(r.error ?? "Could not share that file."); }} /> : null}
              {item.kind === "file" && item.path ? cfg.peers.filter((p) => p.name !== item.from).map((p) => <SheetRow key={p.pid} icon="send" label={`Send on to ${p.name}`} onPress={() => { const it = item; setItem(null); void guard("Adding to the send list…", () => sendFile(p, { uri: it.path, name: it.title || fileNameOf(it.path), size: it.size }), `${it.title} is on the send list for ${p.name}.`); }} /> ) : null}
              {item.kind === "file" && /\.(m4a|mp3|aac|wav|ogg|opus|amr|flac)$/i.test(item.path) ? <SheetRow icon={playing === item.path ? "stop" : "play-arrow"} label={playing === item.path ? "Stop" : "Play"} onPress={() => playFile(item.path)} /> : null}
              {item.kind === "file" && /\.vcf$/i.test(item.path) ? <SheetRow icon="person-add" label="Add to contacts" hint="Opens them in your Contacts app" onPress={() => { const r = openWithApp(item.path, false); setItem(null); if (!r.ok) setNote(r.error ?? "No app on this phone can import contacts from that file."); }} /> : null}
              {item.kind === "file" && item.path ? <SheetRow icon="folder-open" label="Open its folder" hint={parentOf(item.path).replace("/storage/emulated/0/", "")} onPress={() => void openFolder(parentOf(item.path)).then((ok) => { setItem(null); if (!ok) setNote(`Open your file manager and look in ${parentOf(item.path).replace("/storage/emulated/0/", "")}.`); })} /> : null}
              {item.kind === "link" ? <SheetRow icon="open-in-new" label="Open the link" onPress={() => void Linking.openURL(item.text.trim())} /> : null}
              {item.text ? <SheetRow icon="content-copy" label="Copy" onPress={() => void copyText(item.text).then(() => { setItem(null); setNote("Copied."); })} /> : null}
              <SheetRow icon="delete-outline" label="Remove from this list" danger onPress={() => dropItem(item)} />
            </SheetGroup>
          </>
        ) : null}
      </Sheet>
      {scanning ? <QrScanner title={pcAdd ? "Scan the PC screen" : "Scan a QR code"} onText={(t) => void onScanned(t)} onClose={() => setScanning(false)} /> : null}
      {remotePeer ? <PcRemotePanel peer={remotePeer} onClose={() => setRemotePeer(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.28)" },
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  title: { color: "#1F1D1B", flex: 1, fontFamily: "serif", fontSize: 22 },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18, marginBottom: 8, paddingHorizontal: 4, paddingVertical: 4 },
  tiny: { color: "#A19D96", fontSize: 12, marginTop: 2 },
  value: { color: "#1F1D1B", fontSize: 15 },
  empty: { color: "#77736D", fontSize: 14, lineHeight: 20, paddingHorizontal: 8, paddingTop: 24, textAlign: "center" },
  row: { alignItems: "center", flexDirection: "row", gap: 12, paddingHorizontal: 4, paddingVertical: 12 },
  progress: { marginBottom: 8, paddingHorizontal: 4 },
  track: { backgroundColor: "#E7E4DE", borderRadius: 999, height: 6, overflow: "hidden" },
  fill: { backgroundColor: "#A31621", height: 6 },
  code: { color: "#A31621", fontFamily: "serif", fontSize: 40, letterSpacing: 4, paddingVertical: 24, textAlign: "center" },
  addr: { color: "#A31621", fontSize: 20, paddingVertical: 12, textAlign: "center" },
  codeInput: { backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, color: "#1F1D1B", fontSize: 18, letterSpacing: 2, marginBottom: 12, padding: 14 },
  primary: { alignItems: "center", backgroundColor: "#A31621", borderRadius: 999, marginBottom: 8, paddingVertical: 14 },
  primaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  secondary: { alignItems: "center", borderColor: "#E7E4DE", borderRadius: 999, borderWidth: 1, paddingVertical: 14 },
  secondaryText: { color: "#1F1D1B", fontSize: 14, fontWeight: "600" },
  preview: { backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 16, borderWidth: 1, color: "#1F1D1B", fontSize: 14, lineHeight: 20, marginBottom: 12, padding: 12 },
});
