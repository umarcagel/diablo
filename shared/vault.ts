/** Small rules for the vault and app-size screens. Pure and easy to test. */
export const MIN_VAULT_PASSWORD = 6;

/** Why a vault password can't be used yet, or "" when it is fine. */
export function passwordProblem(pw: string, again?: string): string {
  if (pw.length < MIN_VAULT_PASSWORD) return `Use at least ${MIN_VAULT_PASSWORD} characters.`;
  if (again !== undefined && pw !== again) return "The two passwords are different.";
  return "";
}

export type AppSizeRow = { package: string; label: string; app: number; data: number; cache: number; system: boolean };

export const appTotal = (a: Pick<AppSizeRow, "app" | "data" | "cache">): number => a.app + a.data + a.cache;

/** Biggest apps first; built-in apps only when asked for. */
export function sortApps<T extends AppSizeRow>(apps: T[], showSystem: boolean): T[] {
  return apps.filter((a) => showSystem || !a.system).sort((a, b) => appTotal(b) - appTotal(a));
}

/** Names of the files in the vault, shown without the folder they were in. */
export const vaultShownName = (name: string): string => name.split("/").pop() || name;

/** Message after taking files out of the vault. */
export function takeOutSummary(done: number, failed: number): string {
  const base = `${done} file${done === 1 ? "" : "s"} taken out of the vault`;
  return failed ? `${base}, ${failed} could not be.` : `${base}.`;
}
