/** Pure helpers for the Files home, storage breakdown and clean-up pages. */
import { duplicatesToRemove, type FileEntry } from "./phone-format";

export type CategoryId = "image" | "video" | "audio" | "document" | "apk" | "archive" | "other";
export type Stats = Record<string, { count: number; bytes: number }>;

export const CATEGORIES: { id: CategoryId; label: string; icon: string; color: string; tint: string }[] = [
  { id: "image", label: "Images", icon: "image", color: "#E5718F", tint: "#FBE9EE" },
  { id: "audio", label: "Audio", icon: "music-note", color: "#6F7DE0", tint: "#ECEEFC" },
  { id: "video", label: "Videos", icon: "play-circle-filled", color: "#8E5BD6", tint: "#F0E8FA" },
  { id: "apk", label: "Install files", icon: "android", color: "#8DBE3F", tint: "#EFF6E2" },
  { id: "document", label: "Docs", icon: "description", color: "#E0A85C", tint: "#FAF1E3" },
  { id: "archive", label: "Compressed", icon: "folder-zip", color: "#4DAA57", tint: "#E6F4E8" },
  { id: "other", label: "Other files", icon: "insert-drive-file", color: "#5B9BE8", tint: "#E8F0FB" },
];

export const LARGE_BYTES = 100 * 1024 * 1024;
export const HIDDEN_COLOR = "#CFC6C7";

export type OverviewRow = { id: CategoryId; label: string; color: string; count: number; bytes: number };

export type Overview = {
  rows: OverviewRow[];
  seenBytes: number;
  /** What the phone says is used, minus what Diablo can see: apps, system and other apps' private data. */
  unseenBytes: number;
  usedPct: number;
  segments: { color: string; frac: number }[];
};

export function overview(stats: Stats, used: number, total: number): Overview {
  const rows = CATEGORIES.map((c) => ({ id: c.id, label: c.label, color: c.color, count: stats[c.id]?.count ?? 0, bytes: stats[c.id]?.bytes ?? 0 })).filter((r) => r.count > 0);
  rows.sort((a, b) => b.bytes - a.bytes);
  const seen = rows.reduce((n, r) => n + r.bytes, 0);
  const unseen = Math.max(0, used - seen);
  const t = total > 0 ? total : Math.max(used, seen, 1);
  const segments = rows.map((r) => ({ color: r.color, frac: Math.min(1, r.bytes / t) }));
  if (unseen > 0) segments.push({ color: HIDDEN_COLOR, frac: Math.min(1, unseen / t) });
  return { rows, seenBytes: seen, unseenBytes: unseen, usedPct: total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0, segments };
}

export function fitSegments(segments: { color: string; frac: number }[]): { color: string; frac: number }[] {
  const sum = segments.reduce((n, s) => n + s.frac, 0);
  return sum > 1 ? segments.map((s) => ({ ...s, frac: s.frac / sum })) : segments;
}

export const categoryLabel = (id: string): string => CATEGORIES.find((c) => c.id === id)?.label ?? "Files";

export type DupGroup = { size: number; files: FileEntry[] };

/** Everything that could be deleted if one copy of each file is kept (the oldest, usually the original). */
export function reclaimable(groups: DupGroup[]): { extras: FileEntry[]; bytes: number } {
  const extras = duplicatesToRemove(groups);
  return { extras, bytes: extras.reduce((n, f) => n + f.size, 0) };
}

/** True when every copy of a group is selected, which would delete all of them. */
export function wipesAGroup(groups: DupGroup[], selected: string[]): boolean {
  const s = new Set(selected);
  return groups.some((g) => g.files.length > 0 && g.files.every((f) => s.has(f.path)));
}

export const sumBytes = (items: { size: number }[]): number => items.reduce((n, i) => n + i.size, 0);
