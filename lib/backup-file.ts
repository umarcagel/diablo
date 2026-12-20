/** Save a backup straight into a folder the user picks (e.g. Downloads), and read one back. React Native only. */
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";

export async function saveBackupFile(json: string): Promise<{ ok: true; name: string } | { ok: false; reason: string }> {
  const SAF = FileSystem.StorageAccessFramework;
  const perm = await SAF.requestDirectoryPermissionsAsync();
  if (!perm.granted) return { ok: false, reason: "No folder was chosen, so nothing was saved." };
  const name = `diablo-backup-${new Date().toISOString().slice(0, 10)}-${Date.now().toString(36).slice(-4)}`;
  const uri = await SAF.createFileAsync(perm.directoryUri, name, "application/json");
  await FileSystem.writeAsStringAsync(uri, json, { encoding: FileSystem.EncodingType.UTF8 });
  return { ok: true, name: `${name}.json` };
}

export async function readBackupFile(): Promise<{ ok: true; text: string; name: string } | { ok: false; reason: string }> {
  const res = await DocumentPicker.getDocumentAsync({ type: ["application/json", "text/*", "application/octet-stream"], copyToCacheDirectory: true, multiple: false });
  if (res.canceled || !res.assets?.[0]) return { ok: false, reason: "" };
  const a = res.assets[0];
  if ((a.size ?? 0) > 25 * 1024 * 1024) return { ok: false, reason: "That file is too large to be a Diablo backup." };
  const text = await FileSystem.readAsStringAsync(a.uri);
  if (!text.trim()) return { ok: false, reason: `“${a.name}” is empty.` };
  return { ok: true, text, name: a.name };
}

/** Saves any text (the locked memory file) into a folder the person picks. */
export async function saveTextFile(name: string, text: string): Promise<{ ok: true; name: string } | { ok: false; reason: string }> {
  const SAF = FileSystem.StorageAccessFramework;
  const perm = await SAF.requestDirectoryPermissionsAsync();
  if (!perm.granted) return { ok: false, reason: "No folder was chosen, so nothing was saved." };
  const uri = await SAF.createFileAsync(perm.directoryUri, name.replace(/\.dmem$/, ""), "application/octet-stream");
  await FileSystem.writeAsStringAsync(uri, text, { encoding: FileSystem.EncodingType.UTF8 });
  return { ok: true, name };
}
