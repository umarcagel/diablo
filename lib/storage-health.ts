import * as FileSystem from "expo-file-system/legacy";

import { storageReport, type StorageInfo } from "../shared/storage-health";
import { nativeMedia } from "./media/native";

async function folder(name: string): Promise<{ files: number; bytes: number }> {
  const dir = `${FileSystem.documentDirectory}${name}`;
  let files = 0;
  let bytes = 0;
  try {
    for (const n of await FileSystem.readDirectoryAsync(dir)) {
      if (!n.endsWith(".json") && !n.endsWith(".dmem")) continue;
      const i = await FileSystem.getInfoAsync(`${dir}/${n}`);
      if (i.exists && !i.isDirectory) {
        files++;
        bytes += i.size ?? 0;
      }
    }
  } catch { /* the folder does not exist yet */ }
  return { files, bytes };
}

/** A plain-words report of what Diablo stores on this phone. */
export async function storageHealth(): Promise<string> {
  const info: StorageInfo = {
    notes: await folder("notes2"),
    history: await folder("notehist2"),
    memories: await folder("memories2"),
    tasks: await folder("tasks2"),
    databaseBytes: Number(nativeMedia()?.dbBytes?.() ?? 0),
    backups: await folder("backups"),
    freeBytes: await FileSystem.getFreeDiskStorageAsync().catch(() => 0),
  };
  return storageReport(info);
}
