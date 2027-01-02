/** A list that moves a long way by itself (not by a finger) is written to the Activity log, numbers only, at most once in ten minutes. */
import { logActivity } from "./activity";

export type ScrollEvent = { nativeEvent: { contentOffset: { y: number }; layoutMeasurement: { height: number }; contentSize: { height: number } } };

export function makeJumpWatch(where: string) {
  let y = 0;
  let last = 0;
  return (e: ScrollEvent, count: number, byHand = false): void => {
    const now = e.nativeEvent.contentOffset.y;
    const before = y;
    y = now;
    const view = e.nativeEvent.layoutMeasurement.height;
    if (byHand || before <= 0 || Math.abs(now - before) <= view * 3 || Date.now() - last < 600_000) return;
    last = Date.now();
    const total = Math.max(1, e.nativeEvent.contentSize.height);
    void logActivity({ tool: "smoothness", cat: "other", summary: `${where}: a list of ${count} items moved by itself from ${Math.round((before / total) * 100)}% to ${Math.round((now / total) * 100)}% of its length` });
  };
}
