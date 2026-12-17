import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BackHandler, FlatList, Image, Linking, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";

import { SavedTabs } from "@/components/saved-tabs";
import { Sheet, SheetGroup, SheetRow } from "@/components/sheet";
import { continueOnOtherPhone } from "@/lib/link-extras";
import { SCREEN_PANEL } from "@/constants/screen";
import { appAlert } from "@/lib/app-alert";
import { copyText } from "@/lib/clipboard";
import { createText } from "@/lib/files-api";
import { addFromLink, deleteVideo, fetchCaptions, getText, loadVideos, patchVideo } from "@/lib/saved-videos";
import { kv } from "@/lib/storage";
import { addNote } from "@/lib/storage";
import { askAboutAll, askAboutOne, searchVideos, statusOf, thumbOf, videoIdOf, type SavedVideo } from "@/shared/saved-videos";
import { RefreshButton } from "@/components/refresh-button";

const slug = (s: string) => s.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 50) || "video";

export function SavedVideosPanel({ onClose, onAsk, onSwitch }: { onClose: () => void; onAsk: (text: string) => void; onSwitch?: () => void }) {
  const { height } = useWindowDimensions();
  const [list, setList] = useState<SavedVideo[]>([]);
  const [query, setQuery] = useState("");
  const [link, setLink] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");

  const reload = useCallback(() => void loadVideos().then(setList), []);
  useEffect(reload, [reload]);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (open) setOpen(null);
      else onClose();
      return true;
    });
    return () => sub.remove();
  }, [open, onClose]);

  const shown = useMemo(() => searchVideos(list, query), [list, query]);
  const video = list.find((v) => v.id === open) ?? null;

  const save = async () => {
    const text = link.trim();
    if (!text) return;
    if (!videoIdOf(text)) return setNote("That is not a YouTube video link.");
    setBusy("Saving…");
    const r = await addFromLink(text);
    if (!r.ok) {
      setBusy("");
      return setNote(r.error);
    }
    setLink("");
    reload();
    setBusy("Getting captions…");
    const t = await fetchCaptions(r.video.id);
    setBusy("");
    setNote(t.ok ? "Saved, with captions." : `Saved. ${t.error}`);
    reload();
  };

  const getTextFor = async (v: SavedVideo) => {
    setBusy("Getting the text…");
    const r = await getText(v);
    setBusy("");
    if (r.ok) setNote(v.transcript ? "Text updated." : "Text saved.");
    else if (!("declined" in r)) setNote(r.error);
    reload();
  };

  const ask = (v: SavedVideo, q: string) => {
    if (!q.trim()) return;
    if (!v.transcript) return setNote("Get the text first, then ask.");
    onAsk(askAboutOne(v, q.trim()));
  };

  const asNote = async (v: SavedVideo) => {
    if (!v.transcript) return setNote("Get the text first.");
    await addNote(kv, `${v.title}\n${v.url}\n\n${v.transcript.text}`, v.title.slice(0, 80));
    setNote("Saved as a note.");
  };

  const readAloud = async (v: SavedVideo) => {
    if (!v.transcript) return setNote("Get the text first.");
    const spoken = v.transcript.text.replace(/\[\d+:\d{2}(?::\d{2})?\]\s*/g, "");
    const { readText } = await import("@/lib/reader");
    const r = readText(spoken, v.title);
    setNote(r.ok ? "Reading aloud. Say “stop reading” any time." : r.error);
  };

  const exportFile = (v: SavedVideo) => {
    if (!v.transcript) return setNote("Get the text first.");
    const r = createText("Download", `${slug(v.title)}-transcript.txt`, `${v.title}\n${v.url}\n\n${v.transcript.text}`);
    setNote(r.ok ? "Saved in your Download folder." : "Could not save the file.");
  };

  const remove = (v: SavedVideo) =>
    appAlert("Remove this video?", "Only the saved link and text are removed.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => void deleteVideo(v.id).then((l) => { setList(l); setOpen(null); }) },
    ]);

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable android_disableSound accessibilityRole="button" accessibilityLabel="Close saved videos" onPress={onClose} style={styles.backdrop} />
      <View style={[styles.panel, { height: Math.round(height * 0.92) }]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={26} color="#A31621" />
          </Pressable>
          <Text numberOfLines={1} style={styles.title}>Saved videos</Text>
          <RefreshButton onPress={reload} />
        </View>

        {onSwitch ? <SavedTabs current="videos" onSwitch={onSwitch} /> : null}
        <View style={styles.search}>
          <MaterialIcons name="link" size={20} color="#77736D" />
          <TextInput value={link} onChangeText={setLink} placeholder="Paste a YouTube link" placeholderTextColor="#A19D96" autoCapitalize="none" autoCorrect={false} onSubmitEditing={() => void save()} style={styles.input} />
          {link.trim() ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Save video" onPress={() => void save()} style={styles.saveBtn}>
              <Text style={styles.saveText}>Save</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={styles.search}>
          <MaterialIcons name="search" size={20} color="#77736D" />
          <TextInput value={query} onChangeText={setQuery} placeholder="Search titles and what was said" placeholderTextColor="#A19D96" style={styles.input} />
        </View>
        {query.trim() && list.some((v) => v.transcript) ? (
          <Pressable accessibilityRole="button" onPress={() => onAsk(askAboutAll(list, query.trim()))} style={styles.askAll}>
            <MaterialIcons name="auto-awesome" size={18} color="#A31621" />
            <Text style={styles.askAllText}>Ask Diablo across all saved videos</Text>
          </Pressable>
        ) : null}
        {busy || note ? <Text style={styles.hint}>{busy || note}</Text> : null}

        <FlatList
          data={shown}
          keyExtractor={(v) => v.id}
          contentContainerStyle={{ paddingBottom: 36 }}
          ListEmptyComponent={<Text style={styles.empty}>{list.length ? "Nothing matches." : "No videos yet. Share a YouTube link to Diablo and choose “Save video”, or paste one above. Diablo keeps only the link and the text, never the video itself."}</Text>}
          renderItem={({ item: v }) => (
            <Pressable accessibilityRole="button" accessibilityLabel={v.title} onPress={() => { setOpen(v.id); setQuestion(""); setNote(""); }} style={styles.card}>
              <Image source={{ uri: thumbOf(v.id) }} style={styles.thumb} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={2} style={styles.cardTitle}>{v.title}</Text>
                <Text numberOfLines={1} style={styles.tiny}>{v.channel || "YouTube"}</Text>
                <Text numberOfLines={1} style={styles.status}>{v.favourite ? "★ " : ""}{statusOf(v)}{v.watched ? " · Watched" : ""}</Text>
              </View>
            </Pressable>
          )}
        />
      </View>

      <Sheet visible={!!video} title={video?.title ?? ""} onClose={() => setOpen(null)} maxHeight="88%">
        {video ? (
          <>
            <Text style={styles.tiny}>{video.channel || "YouTube"} · {statusOf(video)}</Text>
            <View style={[styles.search, { marginBottom: 12 }]}>
              <TextInput value={question} onChangeText={setQuestion} placeholder="Ask about this video" placeholderTextColor="#A19D96" onSubmitEditing={() => ask(video, question)} style={styles.input} />
              {question.trim() ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Ask" onPress={() => ask(video, question)} style={styles.saveBtn}>
                  <Text style={styles.saveText}>Ask</Text>
                </Pressable>
              ) : null}
            </View>
            {note ? <Text style={styles.hint}>{busy || note}</Text> : busy ? <Text style={styles.hint}>{busy}</Text> : null}
            <SheetGroup>
              <SheetRow icon="auto-awesome" label="Summarise" hint="Main points with times" onPress={() => ask(video, "Summarise this video in the 5 main points, with times.")} />
              <SheetRow icon="checklist" label="Turn steps into tasks" hint="Diablo lists the steps and adds them" onPress={() => ask(video, "List the practical steps or things to do from this video and add each one as a task for me.")} />
              <SheetRow icon="subtitles" label={video.transcript ? "Get the text again" : "Get text"} hint={video.transcript ? "Replaces the saved text" : "Captions first; Gemini only if you agree"} onPress={() => void getTextFor(video)} />
            </SheetGroup>
            <SheetGroup>
              <SheetRow icon="play-circle-outline" label="Open on YouTube" onPress={() => void Linking.openURL(video.url)} />
              <SheetRow icon="phone-android" label="Continue on my other phone" hint="Sends the link there" onPress={() => void continueOnOtherPhone(video.title, video.url, setNote)} />
              <SheetRow icon="description" label="Save text as a note" onPress={() => void asNote(video)} />
              <SheetRow icon="volume-up" label="Read the text aloud" onPress={() => void readAloud(video)} />
              <SheetRow icon="content-copy" label="Copy the text" onPress={() => { if (!video.transcript) setNote("Get the text first."); else void copyText(video.transcript.text).then(() => setNote("Copied.")); }} />
              <SheetRow icon="save-alt" label="Save text as a file" onPress={() => exportFile(video)} />
            </SheetGroup>
            <SheetGroup>
              <SheetRow icon={video.favourite ? "star" : "star-border"} label={video.favourite ? "Remove from favourites" : "Add to favourites"} onPress={() => void patchVideo(video.id, { favourite: !video.favourite }).then(setList)} />
              <SheetRow icon="check-circle-outline" label={video.watched ? "Mark as not watched" : "Mark as watched"} onPress={() => void patchVideo(video.id, { watched: !video.watched }).then(setList)} />
              <SheetRow icon="delete-outline" label="Remove" danger onPress={() => remove(video)} />
            </SheetGroup>
          </>
        ) : null}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.28)" },
  panel: { ...SCREEN_PANEL },
  header: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 8, minHeight: 48 },
  backBtn: { alignItems: "center", height: 44, justifyContent: "center", marginLeft: -8, width: 44 },
  title: { color: "#1F1D1B", flex: 1, fontFamily: "serif", fontSize: 22 },
  search: { alignItems: "center", backgroundColor: "#F9F8F5", borderColor: "#E7E4DE", borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 8, marginBottom: 8, paddingHorizontal: 12 },
  input: { color: "#1F1D1B", flex: 1, fontSize: 14, paddingVertical: 8 },
  saveBtn: { backgroundColor: "#A31621", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  saveText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  askAll: { alignItems: "center", flexDirection: "row", gap: 8, paddingHorizontal: 4, paddingVertical: 6 },
  askAllText: { color: "#A31621", fontSize: 14, fontWeight: "600" },
  hint: { color: "#77736D", fontSize: 12, lineHeight: 18, paddingHorizontal: 4, paddingVertical: 4 },
  empty: { color: "#77736D", fontSize: 14, lineHeight: 20, paddingHorizontal: 8, paddingTop: 24, textAlign: "center" },
  card: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 8 },
  thumb: { backgroundColor: "#E7E4DE", borderRadius: 8, height: 56, width: 100 },
  cardTitle: { color: "#1F1D1B", fontSize: 15, fontWeight: "500", lineHeight: 20 },
  tiny: { color: "#A19D96", fontSize: 12, marginTop: 2 },
  status: { color: "#77736D", fontSize: 12, marginTop: 2 },
});
