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
    for (const n of ["set_brightness", "set_volume", "delete_file", "share_file"]) {
      expect(getTool(n)?.confirm).toBe("ask");
      expect(allowedToolsFor(["web"]).includes(n)).toBe(false);
    }
    // Copying and moving are instant on purpose; deleting is the only file change that asks.
    for (const n of ["move_file", "copy_file", "copy_files", "move_files", "copy_matching", "move_matching", "rename_file", "zip_file", "make_folder", "undo_file_move", "device_notes", "organize_notes", "unzip_file", "zip_files", "folder_size", "create_text_file", "batch_rename"]) {
      expect(getTool(n)?.confirm).toBe("none");
      expect(allowedToolsFor(["web"]).includes(n)).toBe(false);
      expect(allowedToolsFor(["files"]).includes(n)).toBe(true);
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

import { describeTidy, duplicatesToRemove, kindOfName, oldDownloads, planTidy } from "../shared/phone-format";

const f = (path: string, modified: number, size = 1000) => ({ path, name: path.split("/").pop()!, dir: false, size, modified });

describe("file manager helpers", () => {
  it("parses the four file features", () => {
    expect(parsePhone("free up space")?.kind).toBe("space_report");
    expect(JSON.stringify(parsePhone("remove duplicates"))).toBe('{"kind":"cleanup_group","group":"duplicates"}');
    expect(JSON.stringify(parsePhone("clear old installers"))).toBe('{"kind":"cleanup_group","group":"installers"}');
    expect(parsePhone("tidy my downloads")?.kind).toBe("tidy_downloads");
    expect(parsePhone("undo tidy")?.kind).toBe("undo_tidy");
    expect(JSON.stringify(parsePhone("search my files for rent receipt"))).toBe('{"kind":"search_inside_files","query":"rent receipt"}');
    expect(JSON.stringify(parsePhone("share the invoice pdf"))).toBe('{"kind":"share_best_match","query":"invoice"}');
    expect(parsePhone("send mum a text file")?.kind).not.toBe("share_best_match");
  });
  it("classifies and plans a tidy without touching folders or unknown types", () => {
    expect(kindOfName("a.JPG")).toBe("image");
    const items = [f("Download/a.jpg", 1), f("Download/b.pdf", 1), f("Download/c.xyz", 1), { ...f("Download/Old", 1), dir: true }];
    const moves = planTidy(items);
    expect(moves.length).toBe(2);
    expect(moves[0].to).toBe("Download/Images");
    expect(describeTidy(moves).includes("2 files")).toBe(true);
  });
  it("keeps the oldest duplicate and finds old downloads", () => {
    const rem = duplicatesToRemove([{ size: 5, files: [f("x/new.jpg", 200), f("x/orig.jpg", 100)] }]);
    expect(rem.length).toBe(1);
    expect(rem[0].path).toBe("x/new.jpg");
    const now = 1000 * 86400000;
    expect(oldDownloads([f("Download/a", now - 100 * 86400000), f("Download/b", now - 5 * 86400000)], now).length).toBe(1);
  });
  it("new tools are gated behind the files skill", () => {
    for (const n of ["space_report", "cleanup_group", "tidy_downloads", "undo_tidy", "search_inside_files", "share_best_match"]) {
      expect(allowedToolsFor(["web"]).includes(n)).toBe(false);
      expect(allowedToolsFor(["files"]).includes(n)).toBe(true);
    }
    expect(getTool("cleanup_group")?.confirm).toBe("ask");
  });
});

import { describeIndex, describeHits, labelFromWord } from "../shared/phone-format";

describe("smart index helpers", () => {
  it("parses smart search and index commands", () => {
    expect(JSON.stringify(parsePhone("find my receipts"))).toBe('{"kind":"smart_find","label":"receipt"}');
    expect(JSON.stringify(parsePhone("find my passport photo"))).toBe('{"kind":"smart_find","query":"passport","filetype":"image"}');
    expect(JSON.stringify(parsePhone("find the tenancy pdf"))).toBe('{"kind":"smart_find","query":"tenancy","filetype":"document"}');
    expect(JSON.stringify(parsePhone("update file index"))).toBe('{"kind":"file_index","action":"refresh"}');
    expect(JSON.stringify(parsePhone("index status"))).toBe('{"kind":"file_index","action":"status"}');
    expect(labelFromWord("CVs")).toBe("cv");
  });
  it("describes the index and hits", () => {
    expect(describeIndex({ files: 200, read: 100 })).toBe("200 files are indexed and 50% have been read inside (documents, PDFs and photos).");
    expect(describeIndex({ files: 0 }).includes("update file index")).toBe(true);
    expect(describeHits([{ path: "a/b.jpg", name: "b.jpg", dir: false, size: 1, modified: 1, label: "id", snippet: "passport no" }]).includes("[id]")).toBe(true);
  });
  it("gates the new tools behind the files skill", () => {
    expect(allowedToolsFor(["web"]).includes("smart_find")).toBe(false);
    expect(allowedToolsFor(["files"]).includes("file_index")).toBe(true);
    expect(getTool("smart_find")?.confirm).toBe("none");
  });
});

describe("pdf tools", () => {
  it("parses pdf commands", () => {
    expect(JSON.stringify(parsePhone("add page numbers to the tenancy agreement"))).toBe('{"kind":"pdf_add_page_numbers","path":"tenancy agreement"}');
    expect(JSON.stringify(parsePhone("convert report to images"))).toBe('{"kind":"pdf_to_images","path":"report"}');
    expect(JSON.stringify(parsePhone("make a pdf from my last 3 photos"))).toBe('{"kind":"images_to_pdf","latest_images":3}');
  });
  it("gates pdf tools behind the pdf skill and asks first", () => {
    for (const n of ["pdf_add_page_numbers", "images_to_pdf", "pdf_to_images", "text_to_pdf"]) {
      expect(allowedToolsFor(["web"]).includes(n)).toBe(false);
      expect(allowedToolsFor(["pdf"]).includes(n)).toBe(true);
      expect(getTool(n)?.confirm).toBe("ask");
    }
  });
});
