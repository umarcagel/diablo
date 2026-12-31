import { describe, expect, it } from "vitest";
import { AUTO_FILL, contentFitFor, fitLine, nextMode, parseMode, shapeGap } from "../shared/video-fit";

describe("video fit", () => {
  it("cycles fit, stretch, crop", () => {
    expect(nextMode("fit")).toBe("stretch");
    expect(nextMode("stretch")).toBe("crop");
    expect(nextMode("crop")).toBe("fit");
    expect(parseMode(null)).toBe("fit");
    expect(parseMode("crop")).toBe("crop");
  });
  it("fit shows everything, and fills only a very small gap", () => {
    const video = { w: 1920, h: 1080 };
    expect(contentFitFor("fit", { w: 2408, h: 1080 }, video)).toBe("contain"); // a long phone: bars stay rather than stretch
    expect(contentFitFor("fit", { w: 1366, h: 768 }, video)).toBe("fill"); // the PC laptop: the same shape
    expect(contentFitFor("fit", { w: 1920, h: 1000 }, video)).toBe("contain");
    expect(contentFitFor("fit", { w: 1920, h: 1040 }, video)).toBe("fill"); // about 4% apart
    expect(contentFitFor("fit", { w: 2408, h: 1080 }, null)).toBe("contain");
  });
  it("stretch and crop always fill", () => {
    expect(contentFitFor("stretch", { w: 2408, h: 1080 }, { w: 1920, h: 1080 })).toBe("fill");
    expect(contentFitFor("crop", { w: 2408, h: 1080 }, { w: 1920, h: 1080 })).toBe("cover");
  });
  it("measures the gap between two shapes", () => {
    expect(shapeGap({ w: 16, h: 9 }, { w: 16, h: 9 })).toBe(0);
    expect(Math.abs(shapeGap({ w: 20, h: 9 }, { w: 16, h: 9 }) - 0.25) < 0.001).toBe(true);
    expect(AUTO_FILL).toBe(0.06);
  });
  it("the log line has numbers only and says when the window is smaller than the screen", () => {
    const l = fitLine({ w: 2408, h: 1080 }, { w: 2065, h: 1080 }, { w: 1920, h: 1080 }, "fit", "contain");
    expect(l).toContain("2065x1080 on a 2408x1080 screen");
    expect(l).toContain("smaller than the screen");
    expect(fitLine({ w: 100, h: 50 }, { w: 100, h: 50 }, null, "fit", "contain")).toContain("size unknown");
  });
});
