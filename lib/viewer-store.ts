import { cleanResume, RESUME_KEY, withPosition, type ResumeMap } from "../shared/viewer-logic";

async function store() {
  const { default: AsyncStorage } = await import("@react-native-async-storage/async-storage");
  return AsyncStorage;
}

export async function loadResume(): Promise<ResumeMap> {
  try {
    const raw = await (await store()).getItem(RESUME_KEY);
    return cleanResume(raw ? JSON.parse(raw) : {});
  } catch {
    return {};
  }
}

/** Remembers where a video stopped, on this phone only. */
export async function savePosition(path: string, at: number, duration: number): Promise<void> {
  try {
    const s = await store();
    const raw = await s.getItem(RESUME_KEY);
    const next = withPosition(cleanResume(raw ? JSON.parse(raw) : {}), path, at, duration);
    await s.setItem(RESUME_KEY, JSON.stringify(next));
  } catch {
    /* resuming is a convenience only */
  }
}

const FILL_KEY = "diablo.viewer.fill.v1";

/** Whether videos fill the screen (cropping the edges) or show at their true shape. Remembered for all videos. */
export async function loadFill(): Promise<boolean> {
  try {
    return (await (await store()).getItem(FILL_KEY)) === "1";
  } catch {
    return false;
  }
}

export async function saveFill(on: boolean): Promise<void> {
  try {
    await (await store()).setItem(FILL_KEY, on ? "1" : "0");
  } catch {
    /* it just starts at the true shape next time */
  }
}
