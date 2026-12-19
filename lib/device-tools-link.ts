/** The AI's tools for the other phone. Each one asks the user first. */
import { ask, getConfig, hasLink, ringPhone, sendFile, sendItem } from "./link";
import { fileSizeOf } from "./link-extras";
import { fileNameOf, titleOf, type Peer } from "../shared/link";

type Args = Record<string, string | number | boolean>;
type Confirm = (message: string) => Promise<boolean>;
type Out = { ok: boolean; summary: string; result?: Record<string, unknown>; error?: string };

function pick(a: Args): { peer?: Peer; error?: string } {
  if (!hasLink()) return { error: "This version cannot share between phones." };
  const peers = getConfig().peers;
  if (!peers.length) return { error: "No other phone is paired yet. Tell the user to pair one in Menu, Devices." };
  const want = String(a.phone ?? "").trim().toLowerCase();
  if (want) {
    const hit = peers.find((p) => p.name.toLowerCase().includes(want));
    return hit ? { peer: hit } : { error: `No paired phone is called that. Paired: ${peers.map((p) => p.name).join(", ")}.` };
  }
  if (peers.length > 1) return { error: `More than one phone is paired (${peers.map((p) => p.name).join(", ")}). Ask the user which one.` };
  return { peer: peers[0] };
}

/** Asks one paired Windows PC to do one simple thing. */
async function runPcDo(a: Args, confirm: Confirm): Promise<Out> {
  if (!hasLink()) return { ok: false, error: "This version cannot talk to a PC.", summary: "No PC link" };
  const text = String(a.text ?? "").trim().slice(0, 300);
  if (!text) return { ok: false, error: "There is nothing to ask the PC.", summary: "Nothing to do" };
  const want = String(a.pc ?? "").trim().toLowerCase();
  let pc: Peer | undefined;
  for (const p of getConfig().peers) {
    if (want && !p.name.toLowerCase().includes(want)) continue;
    const r = await ask(p, { op: "hello" });
    if (r.ok && /^windows/i.test(String(r.ver ?? ""))) { pc = p; break; }
  }
  if (!pc) return { ok: false, error: "No Windows PC could be reached. It must be paired (Menu, Devices), switched on and on the same Wi-Fi.", summary: "No PC reachable" };
  if (!(await confirm(`Ask ${pc.name} to: ${text}?`))) return { ok: false, error: "The user declined.", summary: "You chose not to ask the PC" };
  const r = await ask(pc, { op: "command", text });
  return r.ok ? { ok: true, summary: `${pc.name}: ${String(r.text ?? "Done.")}`, result: { pc: pc.name, answer: String(r.text ?? "Done.") } } : { ok: false, error: r.error || "The PC did not do it.", summary: "The PC did not do it" };
}

export async function runPhoneLinkTool(name: string, a: Args, confirm: Confirm): Promise<Out> {
  if (name === "pc_do") return runPcDo(a, confirm);
  if (name === "quiet_devices") {
    const on = a.on === true || String(a.on) === "true";
    if (!(await confirm(on ? "Make this phone, your other phone and your PC quiet?" : "Wake up this phone, your other phone and your PC?"))) return { ok: false, error: "The user declined.", summary: "You chose not to" };
    const { quietAll } = await import("./shared-devices");
    const r = await quietAll(on);
    const bits = [r.own ? "this phone" : "", r.devices ? `${r.devices} other device${r.devices === 1 ? "" : "s"}` : ""].filter(Boolean);
    return bits.length ? { ok: true, summary: `${on ? "Quiet" : "Awake"}: ${bits.join(" and ")}`, result: { own: r.own, devices: r.devices, total: r.total, needsDndAccess: !r.own } } : { ok: false, error: "Nothing could be reached.", summary: "No device reached" };
  }
  const { peer, error } = pick(a);
  if (!peer) return { ok: false, error, summary: error ?? "No phone" };
  const no = (what: string): Out => ({ ok: false, error: "The user declined.", summary: `You chose not to ${what}` });
  if (name === "ring_other_phone") {
    if (!(await confirm(`Ring ${peer.name} loudly?`))) return no("ring the phone");
    const r = await ringPhone(peer);
    return r.ok ? { ok: true, summary: `${peer.name} is ringing`, result: { phone: peer.name } } : { ok: false, error: r.error ?? "Could not reach it.", summary: "Could not reach the other phone" };
  }
  if (name === "share_text_to_phone") {
    const text = String(a.text ?? "").trim();
    if (!text) return { ok: false, error: "There is no text to send.", summary: "Nothing to send" };
    if (!(await confirm(`Put this on ${peer.name}?\n\n${text.slice(0, 160)}${text.length > 160 ? "…" : ""}`))) return no("send the text");
    const isLink = /^https?:\/\/\S+$/i.test(text);
    const r = await sendItem(peer, isLink ? "link" : "text", String(a.title ?? "") || titleOf(text, "Shared text"), text);
    return r.ok ? { ok: true, summary: `Put it on the send list for ${peer.name}`, result: { phone: peer.name } } : { ok: false, error: r.error ?? "Could not add it.", summary: "Could not add it to the send list" };
  }
  const path = String(a.path ?? "");
  if (!path.startsWith("/")) return { ok: false, error: "A full file path is needed. Find the file first.", summary: "No file path" };
  const nm = fileNameOf(path);
  if (!(await confirm(`Send “${nm}” to ${peer.name}? It goes as soon as that phone can be reached.`))) return no("send the file");
  const r = await sendFile(peer, { uri: path, name: nm, size: await fileSizeOf(path) });
  return r.ok ? { ok: true, summary: `${nm} is on the send list for ${peer.name}`, result: { phone: peer.name, file: nm } } : { ok: false, error: r.error ?? "Could not add it.", summary: "Could not add the file to the send list" };
}
