/** Wi-Fi device list and live per-app speed: pure helpers, unit tested. */
export type Device = { ip: string; name: string; hint: string; me?: boolean; router?: boolean; diablo?: boolean };
export type AppTotal = { n: string; p: string; w: number; m: number };
export type AppRate = { n: string; p: string; rate: number };

/** Reads the native scan answer. Anything odd gives an empty list. */
export function parseScan(raw: unknown): { ok: boolean; error?: string; devices: Device[] } {
  try {
    const o = (typeof raw === "string" ? JSON.parse(raw) : raw) as { ok?: boolean; error?: string; devices?: unknown };
    if (!o || o.ok !== true || !Array.isArray(o.devices)) return { ok: false, error: String(o?.error ?? "The scan did not work."), devices: [] };
    const devices = (o.devices as Device[])
      .filter((d) => d && typeof d.ip === "string" && /^\d{1,3}(\.\d{1,3}){3}$/.test(d.ip))
      .map((d) => ({ ip: d.ip, name: String(d.name ?? "").slice(0, 40), hint: String(d.hint ?? "").slice(0, 60), me: d.me === true, router: d.router === true, diablo: d.diablo === true }));
    return { ok: true, devices };
  } catch { return { ok: false, error: "The scan did not work.", devices: [] }; }
}

/** The line shown for one device: its name if it shared one, else what it looks like, else just that it answered. */
export function deviceTitle(d: Device): string {
  if (d.me) return "This phone";
  if (d.diablo) return d.name ? `${d.name} (Diablo)` : "Diablo";
  if (d.router) return d.name ? `Router (${d.name})` : "Router";
  return d.name || d.hint || "Unknown device";
}
export const deviceNote = (d: Device): string => [d.ip, d.name && d.hint ? d.hint : ""].filter(Boolean).join(" · ");

/** Speed of each app between two readings of "bytes so far today". Top few apps that moved data, fastest first. */
export function appRates(prev: AppTotal[], cur: AppTotal[], secs: number, top = 5): AppRate[] {
  if (!(secs > 0)) return [];
  const before = new Map(prev.map((a) => [a.p, a.w + a.m]));
  const out: AppRate[] = [];
  for (const a of cur) {
    const was = before.get(a.p);
    if (was === undefined) continue;
    const d = a.w + a.m - was;
    if (d > 0) out.push({ n: a.n, p: a.p, rate: d / secs });
  }
  return out.sort((x, y) => y.rate - x.rate).slice(0, top);
}

/** Only an address that Diablo's own sharing page made is shown as a code. */
export const isShareUrl = (u: string): boolean => /^http:\/\/\d{1,3}(\.\d{1,3}){3}:\d{2,5}\/[0-9a-f]{16}$/.test(u);
