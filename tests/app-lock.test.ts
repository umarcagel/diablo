import { describe, expect, it } from "vitest";
import { LOCK_GRACE_MS, lockMessage, needsLock, parseUnlock } from "../shared/app-lock";

describe("app lock", () => {
  it("locks after the grace time only when switched on", () => {
    expect(needsLock(false, 0, 99_999_999)).toBe(false);
    expect(needsLock(true, 1000, 1000 + LOCK_GRACE_MS - 1)).toBe(false);
    expect(needsLock(true, 1000, 1000 + LOCK_GRACE_MS)).toBe(true);
    expect(needsLock(true, null, 5)).toBe(true);
  });
  it("reads native answers", () => {
    expect(parseUnlock("ok")).toBe("ok");
    expect(parseUnlock("weird")).toBe("error");
    expect(lockMessage("none").includes("screen lock")).toBe(true);
    expect(lockMessage("ok")).toBe("");
  });
});
