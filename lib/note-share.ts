import * as FileSystem from "expo-file-system/legacy";

import { shareBody, shareName, type SharePart, type ShareFormat } from "../shared/note-share";
import { nativeMedia } from "./media/native";

/** Makes one text file of the notes and opens the share sheet. The copy stays in Downloads/Diablo Notes until you delete it. */
export async function shareNotesFile(parts: SharePart[], fmt: ShareFormat): Promise<{ ok: boolean; reason?: string }> {
  if (!parts.length) return { ok: false, reason: "There is nothing to share." };
  const native = nativeMedia();
  if (!native) return { ok: false, reason: "Sharing files is not available in this build." };
  const name = shareName(parts, fmt);
  const mime = fmt === "md" ? "text/markdown" : "text/plain";
  const tmp = `${FileSystem.cacheDirectory}${name}`;
  try {
    await FileSystem.writeAsStringAsync(tmp, shareBody(parts, fmt), { encoding: FileSystem.EncodingType.UTF8 });
    const saved = await native.copyToDownloads(tmp, name, mime, "Diablo Notes");
    const done = native.shareUri(saved.uri, mime, name);
    return done ? { ok: true } : { ok: false, reason: "The share sheet could not open." };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "That did not work." };
  } finally {
    await FileSystem.deleteAsync(tmp, { idempotent: true }).catch(() => undefined);
  }
}
