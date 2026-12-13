import { describe, expect, it } from "vitest";
import { WELCOME_TIPS } from "../shared/welcome";

describe("welcome tips", () => {
  it("has three short tips", () => {
    expect(WELCOME_TIPS.length).toBe(3);
    for (const t of WELCOME_TIPS) expect(t.length < 90).toBe(true);
  });
});
