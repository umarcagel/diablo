import { describe, expect, it } from "vitest";
import { matchPeople, matchSettings } from "../shared/quick-search";

describe("quick search", () => {
  it("finds settings pages by name or keyword", () => {
    expect(matchSettings("blue")[0].screen).toBe("bluetooth");
    expect(matchSettings("brightness")[0].screen).toBe("display");
    expect(matchSettings("hotspot")[0].screen).toBe("wifi");
    expect(matchSettings("zz")).toEqual([]);
    expect(matchSettings("xyzq")).toEqual([]);
  });
  it("finds people with a number, best match first", () => {
    const c = [
      { name: "Mary Jane", numbers: [{ number: "0803" }] },
      { name: "Jane Doe", numbers: [{ number: "0805" }] },
      { name: "Janet", numbers: [] },
    ] as never;
    const r = matchPeople(c, "jane");
    expect(r.map((x) => x.name)).toEqual(["Jane Doe", "Mary Jane"]);
    expect(matchPeople(c, "j")).toEqual([]);
  });
});
