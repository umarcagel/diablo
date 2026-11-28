/** Install files (APKs): what each one is and whether it is still needed. Pure helpers. */

export type ApkRow = {
  path: string;
  size: number;
  modified: number;
  label?: string;
  package?: string;
  version?: string;
  code?: number;
  installedVersion?: string;
  installedCode?: number;
  broken?: boolean;
};

export type ApkStatus = "installed" | "update" | "older" | "new" | "broken";

export function apkStatus(r: ApkRow): ApkStatus {
  if (r.broken || !r.package) return "broken";
  if (r.installedCode === undefined) return "new";
  const c = r.code ?? 0;
  if (c === r.installedCode) return "installed";
  return c > r.installedCode ? "update" : "older";
}

export const STATUS_TEXT: Record<ApkStatus, string> = {
  installed: "Already installed",
  update: "Newer than the installed app",
  older: "Older than the installed app",
  new: "Not installed",
  broken: "Not a working install file",
};

/** Safe to remove: the app is already installed at this version or a newer one, or the file is damaged. */
export const isRedundant = (r: ApkRow): boolean => {
  const s = apkStatus(r);
  return s === "installed" || s === "older" || s === "broken";
};

export function mergeApkInfo(items: { path: string; size: number; modified: number }[], info: Partial<ApkRow>[]): ApkRow[] {
  const by = new Map(info.map((i) => [i.path, i]));
  return items.map((i) => ({ ...i, ...(by.get(i.path) ?? {}) }));
}

export const apkTitle = (r: ApkRow): string => (r.label && r.package ? `${r.label}${r.version ? ` ${r.version}` : ""}` : r.path.split("/").pop() ?? r.path);
