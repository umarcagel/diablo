import { describe, expect, it } from "vitest";
import {
  BOTTOM_THRESHOLD_PX,
  distanceFromBottom,
  initialFollowState,
  onContentChange,
  onJumpPressed,
  onScroll,
} from "../shared/scroll-follow";

const view = 600;
const at = (offsetY: number, contentHeight: number) => ({ offsetY, contentHeight, viewportHeight: view });

describe("conversation follow behaviour", () => {
  it("starts following with the jump button hidden", () => {
    expect(initialFollowState).toEqual({ following: true, showJump: false });
  });

  it("scrolls to the end when content grows while following", () => {
    expect(onContentChange(initialFollowState).scrollToEnd).toBe(true);
  });

  it("does not move the view when the user is reading history", () => {
    const reading = onScroll(initialFollowState, at(100, 2000), true);
    expect(reading).toEqual({ following: false, showJump: true });
    expect(onContentChange(reading).scrollToEnd).toBe(false);
  });

  it("shows the jump button only when away from the newest message", () => {
    const nearBottom = onScroll(initialFollowState, at(2000 - view - BOTTOM_THRESHOLD_PX, 2000), true);
    expect(nearBottom.showJump).toBe(false);
    const away = onScroll(initialFollowState, at(2000 - view - BOTTOM_THRESHOLD_PX - 1, 2000), true);
    expect(away.showJump).toBe(true);
  });

  it("resumes following when the user scrolls back to the bottom", () => {
    const reading = { following: false, showJump: true };
    expect(onScroll(reading, at(2000 - view, 2000), true)).toEqual({ following: true, showJump: false });
  });

  it("ignores programmatic scroll events that are not user driven", () => {
    // Content just grew under the viewport: distance is large but nobody scrolled.
    expect(onScroll(initialFollowState, at(1000, 2400), false)).toEqual(initialFollowState);
    const reading = { following: false, showJump: true };
    expect(onScroll(reading, at(100, 2400), false)).toEqual(reading);
  });

  it("jump button restores following and hides itself", () => {
    expect(onJumpPressed()).toEqual({ following: true, showJump: false });
  });

  it("treats short content as already at the bottom", () => {
    expect(distanceFromBottom({ offsetY: 0, contentHeight: 200, viewportHeight: 600 })).toBe(0);
    expect(onScroll(initialFollowState, { offsetY: 0, contentHeight: 200, viewportHeight: 600 }, true).showJump).toBe(false);
  });
});
