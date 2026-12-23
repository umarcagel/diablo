/** Wi-Fi devices and "Share Diablo" (offers this installed Diablo to another phone on the same Wi-Fi). */
import { parseScan, isShareUrl, type Device } from "../shared/lan";
import { callAsync } from "./files-api";

export type ShareResult = { ok: true; url: string; size: number; minutes: number } | { ok: false; error: string };

export async function startShare(): Promise<ShareResult> {
  const r = await callAsync("shareStart");
  const d = (r.data ?? {}) as { url?: unknown; size?: unknown; minutes?: unknown };
  if (r.ok && typeof d.url === "string" && isShareUrl(d.url)) return { ok: true, url: d.url, size: Number(d.size ?? 0), minutes: Number(d.minutes ?? 10) };
  return { ok: false, error: r.error || "Sharing did not start." };
}
export async function stopShare(): Promise<void> { try { await callAsync("shareStop"); } catch { /* ignore */ } }

export async function scanWifi(): Promise<{ ok: boolean; error?: string; devices: Device[] }> {
  const r = await callAsync("lanScan");
  if (!r.ok) return { ok: false, error: r.error || "The scan did not work.", devices: [] };
  return parseScan(r.data);
}
