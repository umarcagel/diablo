import * as FileSystem from "expo-file-system/legacy";

import { ATTACH_LIMITS, type Attachment } from "../shared/attachments";
import { parseShare, type SharedFile, type SharePayload } from "../shared/share";
import { nativeMedia } from "./media/native";

/** What another app shared with Diablo, taken once. Null when nothing is waiting. */
export async function takeShare(): Promise<SharePayload | null> {
  try {
    const m = nativeMedia();
    if (!m || typeof m.takeShared !== "function") return null;
    return parseShare(await m.takeShared());
  } catch {
    return null;
  }
}

export function onShareReceived(cb: () => void): (() => void) | null {
  try {
    const sub = nativeMedia()?.addListener?.("sharedReceived", () => cb());
    return sub ? () => sub.remove() : null;
  } catch {
    return null;
  }
}

/** A shared picture or PDF as a chat attachment (same size limits as the attach menu). */
export async function attachmentFromShared(f: SharedFile): Promise<Attachment | null> {
  const isPdf = f.mime === "application/pdf" || /\.pdf$/i.test(f.name);
  const limit = isPdf ? ATTACH_LIMITS.maxPdfBytes : ATTACH_LIMITS.maxImageBytes;
  if (f.size > limit * 1.4) return null; // base64 grows by a third
  const data = await FileSystem.readAsStringAsync(f.path, { encoding: FileSystem.EncodingType.Base64 });
  if (isPdf) return data.length * 0.75 > ATTACH_LIMITS.maxPdfBytes ? null : { kind: "pdf", name: f.name, mime: "application/pdf", data };
  if (data.length * 0.75 > ATTACH_LIMITS.maxImageBytes) return null;
  return { kind: "image", name: f.name, mime: f.mime.startsWith("image/") ? f.mime : "image/jpeg", data };
}

export async function cleanSharedFiles(files: SharedFile[]): Promise<void> {
  for (const f of files) await FileSystem.deleteAsync(f.path, { idempotent: true }).catch(() => undefined);
}
