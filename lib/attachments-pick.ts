/** Pick a photo, camera shot or document and turn it into an Attachment (React Native only). */
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";

import { ATTACH_LIMITS, kindFromMime, type Attachment } from "../shared/attachments";
import { DOCX_PARTS, XLSX_PARTS, docxText, officeKind, xlsxText } from "../shared/office";
import { nativeReader } from "./reader-native";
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

const DOC_TYPES = [
  "application/pdf",
  "text/*",
  "application/json",
  "video/*",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/msword",
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/rtf",
];

/** A Word or Excel file read on the phone and turned into text for the AI. */
async function officeAttachment(a: { uri: string; name: string; size?: number }, kind: "docx" | "xlsx"): Promise<Attachment> {
  const reader = nativeReader();
  if (!reader || typeof reader.readZipText !== "function") throw new PickError("Reading Word and Excel files needs the newest Diablo build. Please update the app.");
  if ((a.size ?? 0) > 25 * 1024 * 1024) throw tooBig(a.name);
  let entries: Record<string, string>;
  try {
    entries = JSON.parse(await reader.readZipText(a.uri, kind === "docx" ? DOCX_PARTS : XLSX_PARTS));
  } catch (e) {
    throw new PickError(`“${a.name}” couldn't be read. ${e instanceof Error && e.message ? e.message.replace(/^.*?IllegalStateException:\s*/, "") : "It may be protected or damaged."}`);
  }
  const text = (kind === "docx" ? docxText(entries["word/document.xml"] ?? "") : xlsxText(entries)).trim();
  if (!text) throw new PickError(`“${a.name}” has no text I can read.`);
  const cut = text.length > ATTACH_LIMITS.maxTextChars;
  const body = cut ? `${text.slice(0, ATTACH_LIMITS.maxTextChars)}\n\n[Only the first ${ATTACH_LIMITS.maxTextChars} characters were included.]` : text;
  return { kind: "text", name: a.name, mime: kind === "docx" ? "text/plain" : "text/tab-separated-values", text: body };
}

/** One file (already on the phone) turned into an attachment. Throws PickError with a plain reason. */
async function assetAttachment(a: { uri: string; name: string; mime: string; size?: number }): Promise<Attachment> {
  const mime = a.mime;
  const office = officeKind(a.name, mime);
  if (office === "unsupported-office") throw new PickError(`“${a.name}” is an older or unsupported Office format. Save it as .docx, .xlsx or PDF first.`);
  if (office) return officeAttachment({ uri: a.uri, name: a.name, size: a.size }, office);
  const kind = kindFromMime(mime, a.name) ?? (/\.(jpe?g|png|webp|gif|heic)$/i.test(a.name) ? "image" : null);
  if (!kind) throw new PickError(`“${a.name}”: Diablo can read PDFs, Word, Excel, text files, pictures and videos.`);
  if (kind === "image") {
    if ((a.size ?? 0) > ATTACH_LIMITS.maxImageBytes) throw tooBig(a.name);
    const data = await FileSystem.readAsStringAsync(a.uri, { encoding: FileSystem.EncodingType.Base64 });
    if (data.length * 0.75 > ATTACH_LIMITS.maxImageBytes) throw tooBig(a.name);
    const ext = a.name.toLowerCase().split(".").pop();
    return { kind: "image", name: a.name, mime: mime.startsWith("image/") ? mime : ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg", data };
  }
  if (kind === "video") return videoAttachment({ uri: a.uri, name: a.name, mime: mime || "video/mp4", size: a.size ?? 0, durationMs: null });
  if (kind === "pdf") {
    if ((a.size ?? 0) > ATTACH_LIMITS.maxPdfBytes) throw tooBig(a.name);
    return { kind: "pdf", name: a.name, mime: "application/pdf", data: await FileSystem.readAsStringAsync(a.uri, { encoding: FileSystem.EncodingType.Base64 }) };
  }
  const text = await FileSystem.readAsStringAsync(a.uri);
  if (!text.trim()) throw new PickError(`“${a.name}” is empty.`);
  return { kind: "text", name: a.name, mime: mime || "text/plain", text: text.slice(0, ATTACH_LIMITS.maxTextChars) };
}

/** A file found on the phone (by search) attached to the message. */
export async function attachFromPhone(path: string, name: string, size: number): Promise<Attachment> {
  return assetAttachment({ uri: path.startsWith("file://") ? path : `file://${path}`, name, mime: "", size });
}

/** Choose up to `room` files (PDF, Word, Excel, text, video) at once. Files that fail are reported, the others are kept. */
export async function pickDocuments(room: number): Promise<{ attachments: Attachment[]; problems: string[] }> {
  const res = await DocumentPicker.getDocumentAsync({ type: DOC_TYPES, copyToCacheDirectory: true, multiple: room > 1 });
  const out: Attachment[] = [];
  const problems: string[] = [];
  if (res.canceled || !res.assets?.length) return { attachments: out, problems };
  const chosen = res.assets.slice(0, Math.max(1, room));
  if (res.assets.length > chosen.length) problems.push(`Only ${chosen.length} file${chosen.length === 1 ? "" : "s"} fit in one message, so the rest were left out.`);
  for (const a of chosen) {
    try {
      out.push(await assetAttachment({ uri: a.uri, name: a.name, mime: a.mimeType ?? "", size: a.size }));
    } catch (e) {
      problems.push(e instanceof PickError ? e.message : `“${a.name}” couldn't be attached.`);
    }
  }
  return { attachments: out, problems };
}
