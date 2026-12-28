import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import { useSyncExternalStore } from "react";

import { advance, back, currentTrack, nextRepeat, setShuffle, songTitle, startQueue, type Queue, type Repeat, type Track } from "../shared/music-queue";
import { absolutePath } from "./storage-api";
import { loadResume, savePosition } from "./viewer-store";

export type MusicState = { queue: Queue | null; playing: boolean; cur: number; dur: number; open: boolean };

let state: MusicState = { queue: null, playing: false, cur: 0, dur: 0, open: false };
const subs = new Set<() => void>();
let player: AudioPlayer | null = null;
let loadId = 0;
let lastSaved = 0;

const set = (patch: Partial<MusicState>) => {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
};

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
    if (s.playing && Date.now() - lastSaved > 3000 && state.queue) {
      lastSaved = Date.now();
      const t = currentTrack(state.queue);
      if (t) void savePosition(t.path, cur, dur);
    }
  });
  player = p;
  return p;
}

function folderOf(path: string): string {
  const parts = path.split("/");
  return parts.length > 1 ? parts[parts.length - 2] : "Music";
}

async function load(q: Queue): Promise<void> {
  const t = currentTrack(q);
  if (!t) return;
  const id = ++loadId;
  const p = ensure();
  const abs = absolutePath(t.path);
  if (!abs) {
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
  p.replace({ uri: `file://${abs}` });
  const saved = (await loadResume())[t.path];
  if (id !== loadId) return;
  if (saved) await p.seekTo(saved).catch(() => undefined);
  p.play();
  try {
    p.setActiveForLockScreen(true, { title: songTitle(t.name), artist: folderOf(t.path), albumTitle: "Diablo" });
  } catch {
    /* the notification is a bonus; playing does not need it */
  }
}

/** Starts playing `items` from `index`. The rest of the list plays on afterwards. */
export function playQueue(items: Track[], index: number): void {
  if (!items.length) return;
  const keep = state.queue;
  void load(startQueue(items, index, { shuffle: keep?.shuffle, repeat: keep?.repeat ?? "all" }));
  set({ open: true });
}

export function toggle(): void {
  const p = player;
  if (!p || !state.queue) return;
  if (state.playing) p.pause();
  else p.play();
}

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
  set({ queue: null, playing: false, cur: 0, dur: 0, open: false });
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
