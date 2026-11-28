/** Helpers for the "Back up installed apps" list. Pure and easy to test. */
export type AppRow = { package: string; label: string; version: string; bytes: number; parts: number; system: boolean };

/** Apps the person installed come first by name; built-in apps only when asked for. */
export function visibleApps<T extends AppRow>(apps: T[], showSystem: boolean, query = ""): T[] {
  const q = query.trim().toLowerCase();
  return apps
    .filter((a) => (showSystem || !a.system) && (!q || a.label.toLowerCase().includes(q) || a.package.toLowerCase().includes(q)))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
}

export const totalAppBytes = (apps: AppRow[], chosen: string[]): number => apps.filter((a) => chosen.includes(a.package)).reduce((n, a) => n + a.bytes, 0);

export function backupSummary(done: number, failed: number, parts: number): string {
  const base = `${done} app${done === 1 ? "" : "s"} saved`;
  const split = parts > 0 ? ` ${parts} of them ${parts === 1 ? "is" : "are"} made of several parts, so ${parts === 1 ? "it has" : "they have"} a folder.` : "";
  return failed > 0 ? `${base}, ${failed} could not be copied.${split}` : `${base}.${split}`;
}
