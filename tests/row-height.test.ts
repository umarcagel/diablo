import { describe, expect, it } from "vitest";
import { deviceNoteHeight, evenLayout, fileCellHeight, fileRowHeight, noteRowHeight } from "../shared/row-height";

describe("row heights", () => {
  it("never shrink below the old minimum and grow with text size", () => {
    expect(fileRowHeight(1)).toBe(68);
    expect(fileRowHeight(1.5) > fileRowHeight(1)).toBe(true);
    expect(fileCellHeight(100, 1.3) > fileCellHeight(100, 1)).toBe(true);
    expect(noteRowHeight(true, 1) > noteRowHeight(false, 1)).toBe(true);
    expect(deviceNoteHeight(1) > 80).toBe(true);
  });
  it("gives exact positions", () => {
    const f = evenLayout(68, 40);
    expect(f(null, 0)).toEqual({ length: 68, offset: 40, index: 0 });
    expect(f(null, 10).offset).toBe(40 + 680);
  });
});
