import { parseMode, type FitMode } from "../shared/video-fit";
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
const FIT_KEY = "diablo.viewer.fit.v1";

/** How videos sit on the screen: fit (whole video), stretch or crop. Remembered for all videos; the old fill choice carries over as crop. */
export async function loadFit(): Promise<FitMode> {
  try {
    const s = await store();
    const v = await s.getItem(FIT_KEY);
    if (v) return parseMode(v);
    return (await s.getItem(FILL_KEY)) === "1" ? "crop" : "fit";
  } catch {
    return "fit";
  }
}

export async function saveFit(m: FitMode): Promise<void> {
  try {
    await (await store()).setItem(FIT_KEY, m);
  } catch {
    /* it just starts at fit next time */
  }
}
