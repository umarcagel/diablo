import { describe, expect, it } from "vitest";
import { darkColor, lookToken, mapStyle, nextAppearance, nextTextSize, TEXT_SCALE } from "../shared/files-theme";

describe("files dark mode and text size", () => {
  it("darkens surfaces and lightens writing, but keeps white text on buttons", () => {
    expect(darkColor("backgroundColor", "#FFFFFF")).toBe("#2F2D2B");
    expect(darkColor("color", "#FFFFFF")).toBe("#FFFFFF");
    expect(darkColor("color", "#1F1D1B")).toBe("#ECE9E2");
    expect(darkColor("backgroundColor", "#A31621")).toBe("#A31621");
    expect(darkColor("color", "#A31621")).toBe("#E5606B");
    expect(darkColor("borderBottomColor", "#E7E4DE")).toBe("#42403C");
    expect(darkColor("color", "#123456")).toBe("#123456");
  });
  it("leaves light mode untouched and scales fonts", () => {
    const s = { color: "#1F1D1B", fontSize: 14, padding: 8 };
    expect(mapStyle(s, false, 1)).toBe(s);
    expect(mapStyle(s, true, 1).color).toBe("#ECE9E2");
    expect(mapStyle(s, false, TEXT_SCALE.large).fontSize).toBe(16.1);
    expect(mapStyle(s, false, TEXT_SCALE.larger).padding).toBe(8);
  });
  it("maps named colours only in dark mode", () => {
    expect(lookToken("ink", "#1F1D1B", false)).toBe("#1F1D1B");
    expect(lookToken("ink", "#1F1D1B", true)).toBe("#ECE9E2");
    expect(lookToken("good", "#2E9E5B", true)).toBe("#2E9E5B");
  });
  it("cycles the choices", () => {
    expect(nextAppearance("light")).toBe("dark");
    expect(nextAppearance("auto")).toBe("light");
    expect(nextTextSize("larger")).toBe("normal");
  });
});
