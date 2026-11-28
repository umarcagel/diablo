/** The "Free up space" suggestions. Nothing here deletes anything: each card only opens a list the person can review. */

export type CleanupId = "duplicates" | "videos" | "screenshots" | "downloads" | "apks" | "junk" | "empty";

export type CleanupCard = { id: CleanupId; title: string; hint: string; count: number; bytes: number };

export type CleanupInput = {
  dupCount: number;
  dupBytes: number;
  oldVideos: { count: number; bytes: number };
  oldScreenshots: { count: number; bytes: number };
  oldDownloads: { count: number; bytes: number };
  apks: { count: number; bytes: number };
  junk: { count: number; bytes: number };
  emptyFolders: number;
};

export const VIDEO_DAYS = 90;
export const SCREENSHOT_DAYS = 30;
export const DOWNLOAD_DAYS = 90;

/** Cards with something in them, biggest saving first. Empty folders save no space, so they go last. */
export function cleanupCards(i: CleanupInput): CleanupCard[] {
  const all: CleanupCard[] = [
    { id: "duplicates", title: "Duplicate files", hint: "Identical copies. The oldest of each is kept.", count: i.dupCount, bytes: i.dupBytes },
    { id: "videos", title: "Large old videos", hint: `100 MB or more, not changed for ${VIDEO_DAYS} days.`, count: i.oldVideos.count, bytes: i.oldVideos.bytes },
    { id: "downloads", title: "Old downloads", hint: `Files in Download not touched for ${DOWNLOAD_DAYS} days.`, count: i.oldDownloads.count, bytes: i.oldDownloads.bytes },
    { id: "screenshots", title: "Old screenshots", hint: `Screenshots older than ${SCREENSHOT_DAYS} days.`, count: i.oldScreenshots.count, bytes: i.oldScreenshots.bytes },
    { id: "apks", title: "Install files you no longer need", hint: "APKs of apps that are already installed.", count: i.apks.count, bytes: i.apks.bytes },
    { id: "junk", title: "Temporary and cache files", hint: "Thumbnail caches, unfinished downloads and temp files.", count: i.junk.count, bytes: i.junk.bytes },
  ];
  const cards = all.filter((c) => c.count > 0);
  cards.sort((a, b) => b.bytes - a.bytes);
  if (i.emptyFolders > 0) cards.push({ id: "empty", title: "Empty folders and empty files", hint: "They take no space but add clutter.", count: i.emptyFolders, bytes: 0 });
  return cards;
}

export const totalSaving = (cards: CleanupCard[]): number => cards.reduce((n, c) => n + c.bytes, 0);
