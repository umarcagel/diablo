import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";

import { MAX_PICTURES, type Picture } from "../shared/pdf-maker";
import { nativeMedia } from "./media/native";

export class PdfMakerError extends Error {}

/** Opens the gallery to tick many pictures at once. Returns them in the order Android gives them. */
export async function pickPictures(room: number): Promise<Picture[]> {
  if (room <= 0) throw new PdfMakerError(`That's the most pictures one PDF can hold (${MAX_PICTURES}).`);
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    selectionLimit: Math.min(room, MAX_PICTURES),
    quality: 1,
    allowsEditing: false,
  });
  if (res.canceled) return [];
  return res.assets.map((a, i) => ({ uri: a.uri, name: a.fileName ?? `Picture ${i + 1}` }));
}

export type MadePdf = { uri: string; path: string; pages: number; skipped: number };

export async function makePdf(list: Picture[], name: string, onProgress: (done: number, total: number) => void): Promise<MadePdf> {
  const m = nativeMedia();
  if (!m) throw new PdfMakerError("Making PDFs needs the newest Diablo build. Please update the app.");
  let sub: { remove(): void } | undefined;
  try {
    sub = m.addListener?.("pdfProgress", (e) => onProgress(e.done, e.total));
  } catch {
    sub = undefined;
  }
  try {
    return await m.picturesToPdf(JSON.stringify(list.map((p) => p.uri)), name);
  } catch (e) {
    throw new PdfMakerError(e instanceof Error ? e.message.replace(/^.*?IllegalStateException:\s*/, "") : "The PDF could not be made.");
  } finally {
    sub?.remove();
  }
}

export function stopPdf(): void {
  try {
    nativeMedia()?.cancelPicturesPdf();
  } catch {
    /* ignore */
  }
}

/** The picker copies pictures into the app's cache; remove them when finished so they don't fill the phone. */
export async function cleanPictureCache(list: Picture[]): Promise<void> {
  for (const p of list) {
    if (p.uri.startsWith("file://") && p.uri.includes("/cache/")) await FileSystem.deleteAsync(p.uri, { idempotent: true }).catch(() => undefined);
  }
}

export function openPdf(uri: string): boolean {
  return nativeMedia()?.openUri(uri, "application/pdf") ?? false;
}
export function sharePdf(uri: string, title: string): boolean {
  return nativeMedia()?.shareUri(uri, "application/pdf", title) ?? false;
}
