import { describe, expect, it } from "vitest";
import { buildIssues, cleanLine, groupIssues, parseIssuesCommand, stabilityLine } from "../shared/issues-report";

const at = (h: number, m = 0) => new Date(2027, 0, 1, h, m).toISOString();
const e = (h: number, tool: string, summary: string, ok = true) => ({ at: at(h), tool, where: "device" as const, ok, summary });
const ctx = { version: "3.118.0", android: "14", phone: "Galaxy A06", dayLabel: "Friday 1 January" };

describe("issues report", () => {
  it("blanks quoted names, paths and keys", () => {
    const l = cleanLine('Could not open “Secret plan.docx” at /storage/emulated/0/Documents/x.docx with key=abc123');
    expect(l).not.toContain("Secret");
    expect(l).not.toContain("storage/emulated");
    expect(l).not.toContain("abc123");
  });
  it("groups repeats and names what came just before", () => {
    const g = groupIssues([e(9, "files", "Opened a folder"), e(10, "backup", "Backup failed: no space", false), e(11, "backup", "Backup failed: no space", false), e(12, "alarm", "Alarm set")]);
    expect(g).toHaveLength(1);
    expect(g[0].count).toBe(2);
    expect(g[0].first).toBe("10:00");
    expect(g[0].last).toBe("11:00");
    expect(g[0].before).toBe("files");
  });
  it("names the screen and version of a failure", () => {
    const g = groupIssues([{ ...e(10, "backup", "Backup failed", false), screen: "Files", v: "3.119.0" }]);
    expect(g[0].screen).toBe("Files");
    const r = buildIssues([{ ...e(10, "backup", "Backup failed", false), screen: "Files", v: "3.119.0" }], ctx);
    expect(r.text).toContain("screen: Files");
    expect(r.text).toContain("version 3.119.0");
  });
  it("says no problems when the day was clean", () => {
    const r = buildIssues([e(9, "files", "Opened a folder")], ctx);
    expect(r.problems).toBe(0);
    expect(r.text).toContain("No problems");
  });
  it("lists problems, slow moments and ends with the line for Claude", () => {
    const r = buildIssues([e(9, "sync", "Sync failed", false), e(10, "smoothness", "A list stuttered 3 times"), e(11, "files", "ok")], ctx);
    expect(r.problems).toBe(2);
    expect(r.text).toContain("PROBLEMS");
    expect(r.text).toContain("SLOW MOMENTS");
    expect(r.text).toContain("For Claude:");
    expect(r.text).toContain("Diablo 3.118.0");
  });
  it("does not list a cut-off transfer that finished later", () => {
    const cut = e(7, "receive", "Receiving Diablo-3.111.0.apk from SM-A065F stopped after 57 MB of 127 MB", false);
    const done = e(8, "receive", "Received Diablo-3.111.0.apk (127 MB) from SM-A065F");
    const r = buildIssues([cut, done], ctx);
    expect(r.problems).toBe(0);
    expect(groupIssues([cut, done]).length).toBe(0);
    expect(groupIssues([cut]).length).toBe(1);
  });
  it("reports starts, caught errors and unclean endings", () => {
    const list = [e(8, "startup", "Ready in 2400 ms"), e(9, "startup", "Ready in 3100 ms"), e(10, "startup", "Ready in 1900 ms"), e(11, "crash", "A screen failed and was replaced by the Try again screen: x", false), e(12, "stability", "Diablo did not close cleanly last time")];
    const line = stabilityLine(list);
    expect(line).toContain("3 starts");
    expect(line).toContain("usual 2400 ms");
    expect(line).toContain("slowest 3100 ms");
    expect(line).toContain("1 error caught");
    expect(line).toContain("1 time it did not close cleanly");
    expect(stabilityLine([])).toBe("");
    expect(buildIssues(list, ctx).text).toContain("SPEED AND STABILITY");
    expect(buildIssues([e(8, "startup", "Ready in 2000 ms")], ctx).text).toContain("SPEED AND STABILITY");
  });
  it("understands the command and leaves the daily summary alone", () => {
    expect(parseIssuesCommand("issues report")).toEqual({ daysAgo: 1 });
    expect(parseIssuesCommand("problems report for today")).toEqual({ daysAgo: 0 });
    expect(parseIssuesCommand("daily summary")).toBe(null);
    expect(parseIssuesCommand("I have a problem with my alarm and need you to fix it now please")).toBe(null);
  });
});
