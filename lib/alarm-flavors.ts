import { DEFAULT_FLAVORS, FLAVORS, type Flavor } from "../shared/alarm-content";
import { kv } from "./storage";

const KEY = "diablo.alarm.flavors.v1";

export async function loadFlavors(): Promise<Flavor[]> {
  try {
    const raw = await kv.getItem(KEY);
    if (!raw) return DEFAULT_FLAVORS;
    const ids = (JSON.parse(raw) as unknown[]).filter((x): x is Flavor => FLAVORS.some((f) => f.id === x));
    return ids;
  } catch {
    return DEFAULT_FLAVORS;
  }
}

export async function saveFlavors(flavors: Flavor[]): Promise<void> {
  try {
    await kv.setItem(KEY, JSON.stringify(flavors));
  } catch {
    /* best effort */
  }
}

const BRIEFING_KEY = "diablo.alarm.briefing.v1";

export async function loadBriefingOn(): Promise<boolean> {
  try {
    return (await kv.getItem(BRIEFING_KEY)) !== "off";
  } catch {
    return true;
  }
}

export async function saveBriefingOn(on: boolean): Promise<void> {
  try {
    await kv.setItem(BRIEFING_KEY, on ? "on" : "off");
  } catch {
    /* best effort */
  }
}
