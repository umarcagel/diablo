import { describe, expect, it } from "vitest";
import { editDistance, fixTypos, nearestWord, numberWords } from "../shared/fuzzy";
import { understand } from "../shared/intent";

describe("typos", () => {
  it("counts a swapped pair as one slip", () => {
    expect(editDistance("flashligt", "flashlight")).toBe(1);
    expect(editDistance("donwload", "download")).toBe(1);
    expect(editDistance("cat", "dog")).toBe(3);
  });
  it("fixes only when exactly one known word is close", () => {
    const v = new Set(["battery", "level", "download", "downloads", "light", "night"]);
    expect(nearestWord("batery", v)).toBe("battery");
    expect(nearestWord("battery", v)).toBeNull();
    expect(nearestWord("lev", v)).toBeNull();
    expect(nearestWord("tight", v)).toBeNull(); // two different known words are equally close
    expect(nearestWord("downloas", v)).toBe("download"); // a plural and its single count as one word
    expect(fixTypos("Batery levl", v)).toBe("battery level");
  });
  it("reads number words", () => {
    expect(numberWords("brightness to fifty percent")).toBe("brightness to 50 percent");
    expect(numberWords("volume twenty five")).toBe("volume 25");
    expect(numberWords("a hundred percent")).toBe("a 100 percent");
    expect(numberWords("one hundred")).toBe("100");
    expect(numberWords("one more thing")).toBe("one more thing");
  });
  it("Diablo understands sentences with slips", () => {
    expect(understand("what's the tiem")?.id).toBe("time");
    expect(understand("batery level")?.id).toBe("phone_status");
    expect(understand("turn the flashligt on")?.id).toBe("flashlight");
    expect(understand("set brightnes to fifty percent")?.id).toBe("brightness");
    expect(understand("show my alarsm")?.id).toBe("list_alarms");
    expect(understand("tidy my donwloads")?.id).toBe("tidy_downloads");
  });
  it("still stays quiet about other things", () => {
    expect(understand("tell Mary the batter is cooking")).toBeNull();
    expect(understand("volume")).toBeNull();
  });
});
