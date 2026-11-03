import { describe, expect, it } from "vitest";
import { parsePhone } from "../shared/offline";
import { describeFiles, describeStatus, formatBytes, screenFromWords } from "../shared/phone-format";
import { TOOLS, validateArgs, getTool } from "../shared/agent-tools";
import { allowedToolsFor } from "../shared/skills";

describe("phone control parsing", () => {
  it("reads status questions", () => {
    expect(parsePhone("How much battery do I have?")?.kind).toBe("phone_status");
    expect(parsePhone("storage")?.kind).toBe("phone_status");
  });
  it("parses brightness and volume", () => {
    expect(JSON.stringify(parsePhone("set brightness to 40%"))).toBe('{"kind":"set_brightness","percent":40}');
    expect(JSON.stringify(parsePhone("ring volume 30"))).toBe('{"kind":"set_volume","stream":"ring","percent":30}');
    expect(JSON.stringify(parsePhone("set volume to 150"))).toBe('{"kind":"set_volume","stream":"media","percent":100}');
  });
  it("parses flashlight, dnd and settings screens", () => {
    expect(JSON.stringify(parsePhone("turn on the flashlight"))).toBe('{"kind":"set_flashlight","on":true}');
    expect(JSON.stringify(parsePhone("do not disturb off"))).toBe('{"kind":"set_do_not_disturb","on":false}');
    expect(JSON.stringify(parsePhone("open wifi settings"))).toBe('{"kind":"open_settings_screen","screen":"wifi"}');
  });
  it("parses file commands", () => {
    expect(parsePhone("find large files")?.kind).toBe("find_files");
    expect(parsePhone("find duplicate files")?.kind).toBe("find_duplicates");
    expect(JSON.stringify(parsePhone("find files named report"))).toBe('{"kind":"find_files","query":"report"}');
  });
  it("still parses ordinary phone actions", () => {
    expect(parsePhone("open WhatsApp")?.kind).toBe("open_app");
    expect(parsePhone("what time is it")).toBe(null);
  });
});

describe("phone format", () => {
  it("formats sizes and status", () => {
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(describeStatus({ batteryPercent: 80, charging: true })).toBe("Battery 80% (charging)");
    expect(describeFiles([])).toBe("Nothing found.");
    expect(screenFromWords("bluetooth")).toBe("bluetooth");
  });
});

describe("phone control tools", () => {
  it("every changing tool asks first and is off by default", () => {
    for (const n of ["set_brightness", "set_volume", "move_file", "rename_file", "delete_file", "zip_file", "share_file"]) {
      expect(getTool(n)?.confirm).toBe("ask");
      expect(allowedToolsFor(["web"]).includes(n)).toBe(false);
    }
    expect(allowedToolsFor(["files"]).includes("delete_file")).toBe(true);
    expect(TOOLS.some((t) => t.name === "uninstall_app")).toBe(false);
  });
  it("validates arguments", () => {
    const spec = getTool("set_brightness")!;
    expect(validateArgs(spec, '{"percent":200}').ok).toBe(false);
    expect(validateArgs(spec, '{"percent":50}').ok).toBe(true);
  });
});
