/** Videos the user attached in this session, and the copy uploaded to Gemini for follow-up questions. Kept in memory only. */
export type RemoteVideo = { fileName: string; fileUri: string; mime: string; at: number };
export type VideoItem = {
  id: string;
  name: string;
  uri: string;
  mime: string;
  sizeBytes: number;
  durationMs: number | null;
  remote?: RemoteVideo;
};

let items: VideoItem[] = [];
let counter = 0;

export const videoStore = {
  add(v: Omit<VideoItem, "id" | "remote">): VideoItem {
    counter += 1;
    const item: VideoItem = { ...v, id: `v${counter}` };
    items = [...items.slice(-4), item];
    return item;
  },
  list(): VideoItem[] {
    return items;
  },
  /** By id or by part of the name; with nothing given, the newest one. */
  find(ref?: string): VideoItem | null {
    const r = (ref ?? "").trim().toLowerCase();
    if (!r) return items[items.length - 1] ?? null;
    return items.find((x) => x.id === r) ?? [...items].reverse().find((x) => x.name.toLowerCase().includes(r)) ?? null;
  },
  setRemote(id: string, remote: RemoteVideo | undefined) {
    items = items.map((x) => (x.id === id ? { ...x, remote } : x));
  },
  remove(id: string) {
    items = items.filter((x) => x.id !== id);
  },
  clear() {
    items = [];
  },
};
