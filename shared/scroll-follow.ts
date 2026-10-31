/**
 * Pure logic for "follow the newest message" behaviour in the conversation view.
 *
 * Rules (from the Diablo strategy note):
 *  - After any new message the view stays anchored to the newest one.
 *  - If the user deliberately scrolls up, their reading position is preserved.
 *  - Returning to the bottom (by scrolling or by the jump button) resumes following.
 *  - The jump-to-latest button is shown only while the user is away from the bottom.
 */

/** How close (px) to the bottom still counts as "at the latest message". */
export const BOTTOM_THRESHOLD_PX = 48;

export type ScrollMetrics = {
  offsetY: number;
  contentHeight: number;
  viewportHeight: number;
};

export type FollowState = {
  /** When true, new content scrolls the view to the end automatically. */
  following: boolean;
  /** When true, the small jump-to-latest arrow is visible. */
  showJump: boolean;
};

export const initialFollowState: FollowState = {
  following: true,
  showJump: false,
};

export function distanceFromBottom(m: ScrollMetrics): number {
  return Math.max(0, m.contentHeight - m.viewportHeight - m.offsetY);
}

export function isAtBottom(m: ScrollMetrics): boolean {
  return distanceFromBottom(m) <= BOTTOM_THRESHOLD_PX;
}

/**
 * Called for every scroll event.
 *
 * `userDriven` must be true only while the finger is dragging or a fling is
 * still moving. Scroll events caused by our own scrollToEnd (or by content
 * growing under the viewport) are not user-driven and never switch following
 * off, which is what prevents the view from "fighting" new messages.
 */
export function onScroll(
  prev: FollowState,
  metrics: ScrollMetrics,
  userDriven: boolean,
): FollowState {
  if (isAtBottom(metrics)) {
    return prev.following && !prev.showJump ? prev : { following: true, showJump: false };
  }
  if (userDriven) {
    return prev.following || !prev.showJump
      ? { following: false, showJump: true }
      : prev;
  }
  return prev;
}

/** Content or layout size changed (new message, keyboard opened, ...). */
export function onContentChange(prev: FollowState): { scrollToEnd: boolean } {
  return { scrollToEnd: prev.following };
}

/** The user tapped the jump-to-latest button. */
export function onJumpPressed(): FollowState {
  return { following: true, showJump: false };
}
