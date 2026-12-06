/** Recycle folder entries are stored as "20261206-063012_original name". These helpers show the original name and the time left. */
export const RECYCLE_DAYS = 30;

export function recycleTitle(stored: string): string {
  const m = /^\d{8}-\d{6}_(.+)$/.exec(stored);
  return m ? m[1] : stored;
}

export function recycleWhen(modifiedMs: number, now: number): string {
  const days = Math.floor((now - modifiedMs) / 86_400_000);
  const left = Math.max(0, RECYCLE_DAYS - days);
  const ago = days <= 0 ? "Deleted today" : days === 1 ? "Deleted yesterday" : `Deleted ${days} days ago`;
  return `${ago} · ${left} day${left === 1 ? "" : "s"} left`;
}

/** "Download/Reports/a.pdf" -> "Download/Reports" (the folder it will go back to). */
export function recycleFolder(origin: string | undefined): string {
  if (!origin) return "";
  const i = origin.lastIndexOf("/");
  return i > 0 ? origin.slice(0, i) : "";
}
