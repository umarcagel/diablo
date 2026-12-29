export type StorageInfo = {
  notes: { files: number; bytes: number };
  history: { files: number; bytes: number };
  memories: { files: number; bytes: number };
  tasks: { files: number; bytes: number };
  databaseBytes: number;
  backups: { files: number; bytes: number };
  freeBytes: number;
};

export const isStorageQuestion = (t: string): boolean =>
  /\b(storage|space|memory)\s+(health|check|report|status)\b/i.test(t) || /\bhow much (space|storage)\b.{0,30}\b(diablo|app|notes|backups?)\b/i.test(t) || /\b(diablo|app)\b.{0,20}\b(storage|space)\s+(use|usage|used)\b/i.test(t);

export const mb = (b: number): string => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : b < 1073741824 ? `${(b / 1048576).toFixed(1)} MB` : `${(b / 1073741824).toFixed(1)} GB`);

const part = (label: string, x: { files: number; bytes: number }): string => `${label}: ${mb(x.bytes)}${x.files ? ` in ${x.files} file${x.files === 1 ? "" : "s"}` : ""}`;

export function storageReport(i: StorageInfo): string {
  const warns: string[] = [];
  if (i.freeBytes < 1073741824) warns.push(`The phone has only ${mb(i.freeBytes)} free. Free some space soon.`);
  if (i.backups.bytes > 1073741824) warns.push(`Backups take ${mb(i.backups.bytes)}. Say "clean up my backups" to tidy them.`);
  const lines = [
    "Here is how Diablo is using your phone's space:",
    `- ${part("Notes", i.notes)}`,
    `- ${part("Note history", i.history)}`,
    `- ${part("Memories", i.memories)}`,
    `- ${part("Tasks", i.tasks)}`,
    `- Other app data: ${mb(i.databaseBytes)}`,
    `- ${part("Backups", i.backups)}`,
    `- Free on the phone: ${mb(i.freeBytes)}`,
    warns.length ? warns.join(" ") : "Everything looks healthy. Notes, memories and tasks are stored one file per item, so they can't run out of room.",
  ];
  return lines.join("\n");
}
