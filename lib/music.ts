import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import * as FileSystem from "expo-file-system/legacy";
import { useSyncExternalStore } from "react";

import { advance, back, currentTrack, nextRepeat, setShuffle, songTitle, startQueue, type Queue, type Repeat, type Track } from "../shared/music-queue";
import { nativeMedia } from "./media/native";
import { absolutePath } from "./storage-api";
import { loadResume, savePosition } from "./viewer-store";

export type MusicState = { queue: Queue | null; playing: boolean; cur: number; dur: number; open: boolean; sleepAt: number | null; lists: boolean; songs: boolean; picking: Track[] | null };

let state: MusicState = { queue: null, playing: false, cur: 0, dur: 0, open: false, sleepAt: null, lists: false, songs: false, picking: null };
let noteKey = "";
let sleepTimer: ReturnType<typeof setTimeout> | null = null;
let buttons: { remove(): void } | null = null;
const subs = new Set<() => void>();
let player: AudioPlayer | null = null;
let loadId = 0;
let lastSaved = 0;

const set = (patch: Partial<MusicState>) => {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
  syncNotification();
};

/** Keeps the notification (previous, play or pause, next) in step with the song and the play state. */
function syncNotification(): void {
  const t = state.queue ? currentTrack(state.queue) : null;
  const key = t ? `${t.path}|${state.playing ? 1 : 0}` : "";
  if (key === noteKey) return;
  noteKey = key;
  const native = nativeMedia();
  if (!t) {
    try { native?.musicHide?.(); } catch { /* ignore */ }
    return;
  }
  let shown = false;
  try { shown = !!native?.musicShow?.(songTitle(t.name), folderOf(t.path), state.playing); } catch { /* fall back below */ }
  if (!shown) {
    // Without the native notification, the audio library's own notification (play and pause only) is the fallback.
    try { player?.setActiveForLockScreen(true, { title: songTitle(t.name), artist: folderOf(t.path), albumTitle: "Diablo" }); } catch { /* the notification is a bonus */ }
  }
}

function listenToButtons(): void {
  if (buttons) return;
  try {
    buttons = nativeMedia()?.addListener?.("musicButton", (e) => {
      if (e.action === "prev") prevSong();
      else if (e.action === "next") nextSong();
      else if (e.action === "toggle") toggle();
      else if (e.action === "play" && !state.playing) toggle();
      else if (e.action === "pause" && state.playing) toggle();
      else if (e.action === "stop") stopMusic();
    }) ?? null;
  } catch { /* buttons are a bonus */ }
}

function ensure(): AudioPlayer {
  if (player) return player;
  const p = createAudioPlayer(null);
  p.addListener("playbackStatusUpdate", (s: { currentTime?: number; duration?: number; playing?: boolean; didJustFinish?: boolean }) => {
    const cur = Number(s.currentTime) || 0;
    const dur = Number(s.duration) || 0;
    if (s.didJustFinish) {
      const t = state.queue ? currentTrack(state.queue) : null;
      if (t) void savePosition(t.path, 0, dur);
      const q = state.queue ? advance(state.queue, true) : null;
      if (q) void load(q);
      else set({ playing: false, cur: 0 });
      return;
    }
    set({ playing: !!s.playing, cur, dur: dur || state.dur });
    if (state.sleepAt && Date.now() >= state.sleepAt) fireSleep();
    if (s.playing && Date.now() - lastSaved > 3000 && state.queue) {
      lastSaved = Date.now();
      const t = currentTrack(state.queue);
      if (t) void savePosition(t.path, cur, dur);
    }
  });
  player = p;
  listenToButtons();
  return p;
}

function folderOf(path: string): string {
  const parts = path.split("/");
  return parts.length > 1 ? parts[parts.length - 2] : "Music";
}

async function load(q: Queue, startAt?: number, skipped = 0): Promise<void> {
  const t = currentTrack(q);
  if (!t) return;
  const id = ++loadId;
  const p = ensure();
  const outside = /^(file|content):\/\//.test(t.path); // opened from another app
  const src = outside ? t.path : "";
  const abs = outside ? t.path : absolutePath(t.path);
  if (!abs) {
    set({ queue: q, playing: false });
    return;
  }
  // A file that is gone from the phone is skipped, not an error.
  const here = src.startsWith("content://") ? null : await FileSystem.getInfoAsync(src || `file://${abs}`).catch(() => null);
  if (id !== loadId) return;
  if (here && !here.exists) {
    const nx = skipped < q.items.length ? advance(q, false) : null;
    if (nx) return load(nx, undefined, skipped + 1);
    set({ queue: q, playing: false });
    return;
  }
  // Remember where the song we are leaving stopped.
  if (state.queue && state.cur > 0) {
    const old = currentTrack(state.queue);
    if (old && old.path !== t.path) void savePosition(old.path, state.cur, state.dur);
  }
  set({ queue: q, cur: 0, dur: 0, playing: true });
  try {
    await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: "doNotMix" });
  } catch {
    /* the default mode still plays */
  }
  if (id !== loadId) return;
  p.replace({ uri: src || `file://${abs}` });
  const saved = startAt ?? (await loadResume())[t.path];
  if (id !== loadId) return;
  if (saved) await p.seekTo(saved).catch(() => undefined);
  p.play();
  syncNotification();
}

/** Starts playing `items` from `index`. The rest of the list plays on afterwards. */
export function playQueue(items: Track[], index: number, startAt?: number): void {
  if (!items.length) return;
  const keep = state.queue;
  void load(startQueue(items, index, { shuffle: keep?.shuffle, repeat: keep?.repeat ?? "all" }), startAt);
  set({ open: true });
}

export function toggle(): void {
  const p = player;
  if (!p || !state.queue) return;
  if (state.playing) p.pause();
  else p.play();
}

/** Pauses the music (for example when a video starts). */
export function pauseMusic(): void {
  if (player && state.playing) player.pause();
}

/** Sleep timer: pause after `minutes`, or cancel with null. */
export function setSleep(minutes: number | null): void {
  if (sleepTimer) clearTimeout(sleepTimer);
  sleepTimer = null;
  if (!minutes) return set({ sleepAt: null });
  set({ sleepAt: Date.now() + minutes * 60_000 });
  sleepTimer = setTimeout(fireSleep, minutes * 60_000);
}

function fireSleep(): void {
  if (sleepTimer) clearTimeout(sleepTimer);
  sleepTimer = null;
  try { player?.pause(); } catch { /* ignore */ }
  set({ sleepAt: null, playing: false });
}

export function openSongs(): void { set({ songs: true }); }
export function closeSongs(): void { set({ songs: false }); }
export function openLists(): void { set({ lists: true }); }
export function closeLists(): void { set({ lists: false }); }
/** Opens the "add to a playlist" chooser for these songs. */
export function pickPlaylist(tracks: Track[]): void { if (tracks.length) set({ picking: tracks, lists: true }); }
export function donePicking(): void { set({ picking: null }); }

export function nextSong(): void {
  if (state.queue) {
    const q = advance(state.queue, false);
    if (q) void load(q);
  }
}

export function prevSong(): void {
  const q = state.queue;
  if (!q) return;
  // After a few seconds, previous restarts the song, like every music player.
  if (state.cur > 4 && player) {
    void player.seekTo(0);
    return;
  }
  void load(back(q));
}

export function seekRatio(r: number): void {
  if (player && state.dur > 0) void player.seekTo(Math.max(0, Math.min(1, r)) * state.dur);
}

export function toggleShuffle(): void {
  if (state.queue) set({ queue: setShuffle(state.queue, !state.queue.shuffle) });
}

export function cycleRepeat(): void {
  if (state.queue) set({ queue: { ...state.queue, repeat: nextRepeat(state.queue.repeat) as Repeat } });
}

export function openFull(): void {
  if (state.queue) set({ open: true });
}

export function closeFull(): void {
  set({ open: false });
}

/** Stops the music and removes the notification. */
export function stopMusic(): void {
  loadId++;
  const t = state.queue ? currentTrack(state.queue) : null;
  if (t && state.cur > 0) void savePosition(t.path, state.cur, state.dur);
  try {
    player?.pause();
    player?.clearLockScreenControls?.();
  } catch {
    /* ignore */
  }
  if (sleepTimer) clearTimeout(sleepTimer);
  sleepTimer = null;
  set({ queue: null, playing: false, cur: 0, dur: 0, open: false, sleepAt: null });
}

export function useMusic(): MusicState {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => state,
  );
}
