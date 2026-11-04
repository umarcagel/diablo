import { describe, expect, it } from "vitest";
import { canShow, downloadsSuggestion, storageSuggestion } from "../shared/suggest";
import { defaultSettings } from "../lib/settings";

const GB = 1024 ** 3;

describe("suggestions", () => {
  it("suggests only when storage is really low", () => {
    expect(storageSuggestion(2 * GB, 64 * GB)?.includes("almost full")).toBe(true);
    expect(storageSuggestion(30 * GB, 64 * GB)).toBe(null);
    expect(storageSuggestion(undefined, 64 * GB)).toBe(null);
  });
  it("suggests downloads cleanup only for a meaningful amount", () => {
    expect(downloadsSuggestion(2, 900 * 1024 * 1024)).toBe(null);
    expect(downloadsSuggestion(12, 900 * 1024 * 1024)?.includes("remove old downloads")).toBe(true);
  });
  it("does not repeat within the cooldown", () => {
    const now = Date.parse("2026-11-04T10:00:00Z");
    expect(canShow({ storage: "2026-11-03T10:00:00Z" }, "storage", now)).toBe(false);
    expect(canShow({ storage: "2026-10-30T10:00:00Z" }, "storage", now)).toBe(true);
    expect(canShow({}, "storage", now)).toBe(true);
  });
});

describe("voice pause setting", () => {
  it("defaults to 15 seconds", () => {
    expect(defaultSettings.voiceSilenceSeconds).toBe(15);
  });
});
