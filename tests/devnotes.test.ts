import { describe, expect, it } from "vitest";

import { applyOverrides, findDuplicates, parseOverrides, sourceCounts, sourceOf, classify, describeNotes, excerptOf, isNoteName, recentForTasks, searchDeviceNotes, tidyPlan, titleOf, topicCounts, topicOf, type DeviceNote } from "../shared/devnotes";
import { scanNote } from "../shared/inbox";

const n = (path: string, text: string, o: Partial<DeviceNote> = {}): DeviceNote => ({ path, name: path.split("/").pop()!, size: text.length, modified: 1000, text, read: true, ...o });

describe("notes on this phone", () => {
  it("accepts only note-like files", () => {
    expect(isNoteName("ideas.txt")).toBe(true);
    expect(isNoteName("Plan.DOCX")).toBe(true);
    expect(isNoteName("a.md")).toBe(true);
    expect(isNoteName("photo.jpg")).toBe(false);
    expect(isNoteName("README.txt")).toBe(false);
    expect(isNoteName(".hidden.txt")).toBe(false);
    expect(titleOf("my_shopping_list.txt")).toBe("my shopping list");
  });
  it("sorts files into topics and says why", () => {
    expect(topicOf(n("Download/invoice march.txt", "Invoice for rent payment, balance due in naira")).topic).toBe("money");
    expect(topicOf(n("Documents/groceries.txt", "buy rice at the market, buy oil")).topic).toBe("shopping");
    expect(topicOf(n("Documents/meeting.docx", "Agenda: project deadline with the client")).topic).toBe("work");
    expect(topicOf(n("Documents/x.txt", "- milk\n- eggs\n- bread\n- soap")).topic).toBe("lists");
    expect(topicOf(n("WhatsApp/Media/WhatsApp Chat with Ali.txt", "12/11/26, 10:00 - Ali: hi")).topic).toBe("chats");
    expect(topicOf(n("Documents/random.txt", "nothing special here")).topic).toBe("other");
    expect(topicOf(n("Documents/m.txt", "meeting about the project")).why.length).toBeGreaterThan(0);
  });
  it("drops empty files and counts topics", () => {
    const list = classify([n("a/inv.txt", "invoice for the payment of rent today"), n("a/empty.txt", " "), n("a/pic.jpg", "x"), n("a/new.txt", "", { read: false })]);
    expect(list.map((x) => x.name).sort()).toEqual(["inv.txt", "new.txt"]);
    expect(topicCounts(list).find((t) => t.topic === "money")?.count).toBe(1);
  });
  it("searches by all words, newest first", () => {
    const list = classify([n("a/one.txt", "solar panel quote from Ahmed", { modified: 1 }), n("b/two.txt", "solar quote for the church", { modified: 5 }), n("c/three.txt", "unrelated notes about cooking dinner", { modified: 9 })]);
    expect(searchDeviceNotes(list, "solar quote").map((x) => x.name)).toEqual(["two.txt", "one.txt"]);
    expect(searchDeviceNotes(list, "solar quote ahmed").map((x) => x.name)).toEqual(["one.txt"]);
    expect(searchDeviceNotes(list, "").length).toBe(3);
  });
  it("plans a tidy copy by topic without touching copies already made", () => {
    const list = classify([n("Download/invoice.txt", "invoice and payment of rent due"), n("Documents/Diablo Notes by topic/Money/invoice.txt", "invoice and payment of rent due"), n("Download/shop.txt", "buy rice at the market and buy oil")]);
    const plan = tidyPlan(list);
    expect(plan.map((p) => p.label)).toEqual(["Money", "Shopping"]);
    expect(plan[0].paths).toEqual(["Download/invoice.txt"]);
    expect(plan[0].folder).toBe("Documents/Diablo Notes by topic/Money");
  });
  it("only scans recent, non-chat files for tasks", () => {
    const list = classify([n("a/old.txt", "meeting about the project deadline", { modified: 10 }), n("a/new.txt", "meeting about the project deadline", { modified: 900 }), n("WhatsApp/chat.txt", "meeting about the project deadline", { modified: 900 })]);
    expect(recentForTasks(list, 500).map((x) => x.name)).toEqual(["new.txt"]);
  });
  it("finds dates in file text as suggestions that come from a file", () => {
    const s = scanNote({ id: "dev-1", title: "Church plan", text: "Reminder: pay the contractor on 5 December 2026\nnothing here" }, new Date("2026-11-27T10:00:00Z"), "file");
    expect(s.length).toBe(1);
    expect(s[0].source).toBe("file");
    expect(s[0].why).toContain("file");
  });
  it("shortens text and describes results", () => {
    expect(excerptOf("a  b\n c", 50)).toBe("a b c");
    expect(excerptOf("x".repeat(300), 20).length).toBe(20);
    expect(describeNotes([])).toBe("No notes found.");
    expect(describeNotes(classify([n("a/x.txt", "invoice payment rent")]))).toContain("a/x.txt — Money");
  });
});

describe("sources, duplicates and tidy layouts", () => {
  it("names where a file came from", () => {
    expect(sourceOf("Android/media/com.whatsapp/WhatsApp/Media/Documents/a.txt")).toBe("whatsapp");
    expect(sourceOf("Telegram/Telegram Documents/a.txt")).toBe("telegram");
    expect(sourceOf("Download/a.txt")).toBe("downloads");
    expect(sourceOf("Documents/a.txt")).toBe("documents");
    expect(sourceOf("Documents/Notes/a.txt")).toBe("notes");
    expect(sourceOf("Other/a.txt")).toBe("other");
  });
  it("sorts a WhatsApp file by what it says, not by where it came from", () => {
    const l = classify([n("Android/media/com.whatsapp/Documents/Inventory List.txt", "inverter 5kva stock 3, battery stock 10, supplier price list")]);
    expect(l[0].source).toBe("whatsapp");
    expect(l[0].topic).toBe("business");
    expect(sourceCounts(l)[0].label).toBe("WhatsApp");
  });
  it("finds the same document received twice", () => {
    const text = "Dear sir, I am writing to apply for the position of technician at your company.";
    const l = classify([n("Download/a.txt", text, { modified: 1 }), n("Documents/b.txt", text, { modified: 2 }), n("Documents/c.txt", "something else entirely different and long enough to count")]);
    const g = findDuplicates(l);
    expect(g.length).toBe(1);
    expect(g[0][0].path).toBe("Documents/b.txt");
  });
  it("lays out a tidy copy three ways and keeps hand moves", () => {
    const l = classify([n("Download/a.txt", "invoice payment rent due", { modified: Date.UTC(2026, 10, 5) }), n("Android/media/com.whatsapp/b.txt", "invoice payment rent due again", { modified: Date.UTC(2026, 11, 5) })]);
    expect(tidyPlan(l).map((g) => g.label)).toEqual(["Money"]);
    expect(tidyPlan(l, "topic-source").map((g) => g.label).sort()).toEqual(["Money / Downloads", "Money / WhatsApp"]);
    expect(tidyPlan(l, "topic-month").map((g) => g.label).sort()).toEqual(["Money / 2026-11", "Money / 2026-12"]);
    const moved = applyOverrides(l, { "Download/a.txt": "work" });
    expect(moved[0].topic).toBe("work");
    expect(parseOverrides('{"x":"work","y":"nope"}')).toEqual({ x: "work" });
  });
});
