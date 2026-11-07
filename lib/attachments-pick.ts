/** Pick a photo, camera shot or document and turn it into an Attachment (React Native only). */
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";

import { ATTACH_LIMITS, kindFromMime, type Attachment } from "../shared/attachments";
import { videoStore } from "./video/store";

export class PickError extends Error {}

const tooBig = (name: string) => new PickError(`“${name}” is too large to send. Try a smaller file or a lower-resolution photo.`);

/** A video is never read into memory: only its place on the phone, size and length are kept. */
async function videoAttachment(v: { uri: string; name: string; mime: string; size: number; durationMs: number | null }): Promise<Attachment> {
  let size = v.size;
  if (!size) {
    const info = await FileSystem.getInfoAsync(v.uri).catch(() => null);
    size = info && info.exists && "size" in info ? Number(info.size) || 0 : 0;
  }
  const mb = Math.round(ATTACH_LIMITS.maxVideoBytes / (1024 * 1024));
  if (size > ATTACH_LIMITS.maxVideoBytes) throw new PickError(`“${v.name}” is too large to send (limit ${mb} MB). Trim it or pick a shorter video.`);
  const item = videoStore.add({ name: v.name, uri: v.uri, mime: v.mime, sizeBytes: size, durationMs: v.durationMs && v.durationMs > 0 ? Math.round(v.durationMs) : null });
  return { kind: "video", name: v.name, mime: v.mime, uri: v.uri, sizeBytes: size, durationMs: item.durationMs ?? undefined, videoId: item.id };
}

export async function pickImage(fromCamera: boolean): Promise<Attachment | null> {
  if (fromCamera) {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new PickError("Camera permission is blocked. Allow it in Android Settings > Apps > Diablo AI > Permissions.");
  }
  // The gallery offers pictures and videos; the camera takes pictures.
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: fromCamera ? ["images"] : ["images", "videos"], quality: 0.6, base64: true, allowsEditing: false };
  const res = fromCamera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  if (a.type === "video") {
    return videoAttachment({ uri: a.uri, name: a.fileName ?? `video-${Date.now().toString(36)}.mp4`, mime: a.mimeType ?? "video/mp4", size: a.fileSize ?? 0, durationMs: a.duration ?? null });
  }
  if (!a.base64) throw new PickError("That picture couldn't be read. Try another one.");
  const name = a.fileName ?? `photo-${Date.now().toString(36)}.jpg`;
  if (a.base64.length * 0.75 > ATTACH_LIMITS.maxImageBytes) throw tooBig(name);
  return { kind: "image", name, mime: a.mimeType ?? "image/jpeg", data: a.base64 };
}

export async function pickDocument(): Promise<Attachment | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ["application/pdf", "text/*", "application/json", "video/*"],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  const mime = a.mimeType ?? "";
  const kind = kindFromMime(mime, a.name);
  if (!kind || kind === "image") throw new PickError("Diablo AI can read PDFs, text files, pictures and videos. Pick one of those.");
  if (kind === "video") return videoAttachment({ uri: a.uri, name: a.name, mime: mime || "video/mp4", size: a.size ?? 0, durationMs: null });
  if (kind === "pdf") {
    if ((a.size ?? 0) > ATTACH_LIMITS.maxPdfBytes) throw tooBig(a.name);
    const data = await FileSystem.readAsStringAsync(a.uri, { encoding: FileSystem.EncodingType.Base64 });
    return { kind: "pdf", name: a.name, mime: "application/pdf", data };
  }
  const text = await FileSystem.readAsStringAsync(a.uri);
  if (!text.trim()) throw new PickError(`“${a.name}” is empty.`);
  return { kind: "text", name: a.name, mime: mime || "text/plain", text: text.slice(0, ATTACH_LIMITS.maxTextChars) };
}
