/** Peer-to-peer skill sharing (see shared/p2p.ts): signed bundles you hand to anyone, accepted only from keys you approved. */
import { addTrusted, judgeBundle, makeBundle, parseBundle, parseP2pCmd, parseTrusted, payloadOf, shortId, skillsIn, type Trusted } from "../shared/p2p";
import { arrivalLine, mergeSkills } from "../shared/taught-skills";
import { logActivity } from "./activity";
import { readBackupFile, saveTextFile } from "./backup-file";
import { loadGone, saveGone } from "./brain-routines";
import { callAsync } from "./files-api";
import { getConfig } from "./link";
import { kv } from "./storage";
import { loadSkills, storeSkills } from "./taught-skills";

const TRUSTED = "diablo.p2p.trusted.v1";
const PENDING = "diablo.p2p.pending.v1";

const loadTrusted = async (): Promise<Trusted[]> => { try { return parseTrusted(JSON.parse((await kv.getItem(TRUSTED)) ?? "[]")); } catch { return []; } };

/** This phone's public signing key (made on first use), or null when this build cannot sign. */
export async function myKey(): Promise<string | null> {
  const r = await callAsync("identityInfo");
  return r.ok && typeof r.data?.key === "string" ? r.data.key : null;
}

/** Signs this phone's skills and saves them as a file to send to anyone. */
export async function shareSkills(): Promise<string> {
  const key = await myKey();
  if (!key) return "This version of the app cannot sign files yet.";
  const skills = (await loadSkills()).filter((s) => s.allowed !== false);
  if (!skills.length) return "I have no skills of my own to share yet. Say “teach yourself to …” first.";
  const payload = payloadOf(skills, Date.now());
  const s = await callAsync("identitySign", payload);
  if (!s.ok || typeof s.data?.sig !== "string") return "I could not sign the file just now.";
  const text = makeBundle(key, getConfig().name || "A Diablo", payload, s.data.sig);
  const saved = await saveTextFile(`diablo-skills-${new Date().toISOString().slice(0, 10)}.dskills`, text);
  if (!saved.ok) return saved.reason || "Nothing was saved.";
  void logActivity({ tool: "p2p", cat: "other", summary: `Made a signed skills file with ${skills.length} skill${skills.length === 1 ? "" : "s"}` });
  return `Saved “${saved.name}” with ${skills.length} skill${skills.length === 1 ? "" : "s"}, signed by this phone. Send it to anyone with any app. Their Diablo takes it in only if they trust your key (${shortId(key)}).`;
}

/** Reads a skills file from this phone's files. */
export async function importSkills(): Promise<string> {
  const f = await readBackupFile();
  if (!f.ok) return f.reason || "No file chosen.";
  return importBundleText(f.text);
}

export async function importBundleText(text: string): Promise<string> {
  const b = parseBundle(text);
  if (!b) return "That is not a Diablo skills file.";
  const v = await callAsync("identityVerify", b.key, b.payload, b.sig);
  const valid = v.ok && v.data?.valid === true;
  const verdict = judgeBundle(b, valid, await loadTrusted(), (await myKey()) ?? "");
  if (verdict.kind === "badsig") return "I could not confirm who signed that file, or it was changed after signing, so I did not take anything from it.";
  if (verdict.kind === "unknown") {
    await kv.setItem(PENDING, text);
    return `This file is signed by “${verdict.name}” (key ${verdict.id}), whom you have not approved. If you know them, check that id with them, then say “trust ${verdict.id}” and I will take their skills in. Otherwise ignore it.`;
  }
  const incoming = skillsIn(b);
  if (!incoming.length) return "The file had no skills that pass my safety rules.";
  const ids = incoming.map((s) => s.id);
  const gone = (await loadGone()).filter((g) => !ids.includes(g));
  const m = mergeSkills(await loadSkills(), incoming, gone);
  await saveGone(gone);
  await storeSkills(m.list);
  void logActivity({ tool: "p2p", cat: "other", who: verdict.name, summary: `Took in skills from ${verdict.name}` });
  return arrivalLine(m, verdict.name) ?? "I already have all of those skills.";
}

/** "share my skills", "import skills", "trust abc123", "who do I trust", "what is my sharing key". Null for other sentences. */
export async function p2pCommand(text: string): Promise<string | null> {
  try {
    const c = parseP2pCmd(text);
    if (!c) return null;
    if (c.kind === "share") return await shareSkills();
    if (c.kind === "import") return await importSkills();
    if (c.kind === "mykey") { const k = await myKey(); return k ? `This phone's sharing key id is ${shortId(k)}. Friends can check it before they trust you.` : "This version cannot make a sharing key yet."; }
    const list = await loadTrusted();
    if (c.kind === "who") return list.length ? `You trust: ${list.map((t) => `${t.name} (${t.id})`).join(", ")}.` : "You have not approved anyone yet. Keys you approve can send you skills.";
    const w = c.who.toLowerCase();
    if (c.kind === "untrust") {
      const t = list.find((x) => x.id === w || x.name.toLowerCase() === w);
      if (!t) return null;
      await kv.setItem(TRUSTED, JSON.stringify(list.filter((x) => x.key !== t.key)));
      return `I no longer accept skills from ${t.name}.`;
    }
    const pending = (await kv.getItem(PENDING)) ?? "";
    const b = parseBundle(pending);
    if (!b || (shortId(b.key) !== w && b.name.toLowerCase() !== w)) return null;
    await kv.setItem(TRUSTED, JSON.stringify(addTrusted(list, b.key, b.name, Date.now())));
    await kv.setItem(PENDING, "");
    return `Trusting ${b.name}. ${await importBundleText(pending)}`;
  } catch { return null; }
}
