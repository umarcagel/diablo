/** Pick a photo, camera shot or document and turn it into an Attachment (React Native only). */
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";

import { ATTACH_LIMITS, kindFromMime, type Attachment } from "../shared/attachments";

export class PickError extends Error {}

const tooBig = (name: string) => new PickError(`“${name}” is too large to send. Try a smaller file or a lower-resolution photo.`);

export async function pickImage(fromCamera: boolean): Promise<Attachment | null> {
  if (fromCamera) {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new PickError("Camera permission is blocked. Allow it in Android Settings > Apps > Diablo AI > Permissions.");
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.6, base64: true, allowsEditing: false };
  const res = fromCamera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  if (!a.base64) throw new PickError("That picture couldn't be read. Try another one.");
  const name = a.fileName ?? `photo-${Date.now().toString(36)}.jpg`;
  if (a.base64.length * 0.75 > ATTACH_LIMITS.maxImageBytes) throw tooBig(name);
  return { kind: "image", name, mime: a.mimeType ?? "image/jpeg", data: a.base64 };
}

export async function pickDocument(): Promise<Attachment | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ["application/pdf", "text/*", "application/json"],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  const mime = a.mimeType ?? "";
  const kind = kindFromMime(mime, a.name);
  if (!kind || kind === "image") throw new PickError("Diablo AI can read PDFs, text files and pictures. Pick one of those.");
  if (kind === "pdf") {
    if ((a.size ?? 0) > ATTACH_LIMITS.maxPdfBytes) throw tooBig(a.name);
    const data = await FileSystem.readAsStringAsync(a.uri, { encoding: FileSystem.EncodingType.Base64 });
    return { kind: "pdf", name: a.name, mime: "application/pdf", data };
  }
  const text = await FileSystem.readAsStringAsync(a.uri);
  if (!text.trim()) throw new PickError(`“${a.name}” is empty.`);
  return { kind: "text", name: a.name, mime: mime || "text/plain", text: text.slice(0, ATTACH_LIMITS.maxTextChars) };
}
