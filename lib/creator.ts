/** The creator ritual wiring: opens the sealed block on this phone, keeps the lock, and tells Diablo who made it. */
import { createRitual } from "../shared/creator-ritual";
import { remember } from "../shared/brain/personal";
import { callAsync } from "./files-api";
import { essence } from "./creator-essence";
import { loadPersonal } from "./brain-personal";
import { kv } from "./storage";
import { reportError } from "./report-error";

const LOCK = "diablo.cr.lock.v1";
const PERSONAL = "diablo.personal.v1";

export const ritual = createRitual({
  open: async (password, name) => {
    const back = await callAsync("creatorOpen", password, name, essence());
    return Boolean(back.ok && (back.data as { ok?: boolean } | undefined)?.ok);
  },
  now: () => Date.now(),
  loadLock: async () => { try { const v = JSON.parse((await kv.getItem(LOCK)) ?? "{}"); return { fails: Number(v.fails) || 0, until: Number(v.until) || 0 }; } catch { return { fails: 0, until: 0 }; } },
  saveLock: async (v) => { try { await kv.setItem(LOCK, JSON.stringify(v)); } catch (e) { reportError("creator", e); /* ignore */ } },
  // Kept on this phone only, like everything personal: not shared with other devices, not used for study.
  onProved: async (name) => { await kv.setItem(PERSONAL, JSON.stringify(remember(await loadPersonal(), { k: "creator", v: name }))); },
});
