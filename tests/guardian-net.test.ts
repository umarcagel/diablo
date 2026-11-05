import { describe, expect, it } from "vitest";
import { parsePhone } from "../shared/offline";
import { daysRecorded, describeAnomalies, detectAnomalies, meanStd } from "../shared/baseline";
import { describeData, describeDns, describeNotifications, describeRoutines } from "../shared/guardian";
import { allowedToolsFor } from "../shared/skills";
import { getTool } from "../shared/agent-tools";

const days = (vals: number[], today: number) => {
  const o: Record<string, number> = {};
  vals.forEach((v, i) => (o[`2026-10-${String(10 + i).padStart(2, "0")}`] = v));
  o["2026-10-30"] = today;
  return o;
};

describe("baselines", () => {
  it("maths", () => {
    expect(meanStd([2, 4, 4, 4, 5, 5, 7, 9]).std).toBe(2);
  });
  it("flags a 4x data day and nothing else", () => {
    const b = { dataMb: { "a.app": days([50, 55, 45, 50, 52, 48], 200), "b.app": days([50, 55, 45, 50, 52, 48], 52) }, names: { "a.app": "Alpha", "b.app": "Beta" }, today: "2026-10-30" };
    const list = detectAnomalies(b);
    expect(list.length).toBe(1);
    expect(list[0].name).toBe("Alpha");
    expect(describeAnomalies(list, 7).includes("Alpha used 4x its usual data today")).toBe(true);
  });
  it("needs enough history and a minimum size", () => {
    expect(detectAnomalies({ dataMb: { x: days([10, 10, 10], 500) }, today: "2026-10-30" }).length).toBe(0);
    expect(detectAnomalies({ dataMb: { x: days([1, 1, 1, 1, 1, 1], 10) }, today: "2026-10-30" }).length).toBe(0);
    expect(describeAnomalies([], 2).includes("Still learning")).toBe(true);
    expect(describeAnomalies([], 9).includes("Nothing unusual")).toBe(true);
    expect(daysRecorded({ dataMb: { x: { a: 1, b: 2 } }, notifications: { y: { b: 1, c: 1 } } })).toBe(3);
  });
});

describe("formatters", () => {
  it("data, notifications, dns, routines", () => {
    expect(describeData([{ name: "A", wifiMb: 100, mobileMb: 50 }], 7, 50, 100).includes("1. A")).toBe(true);
    expect(describeNotifications([{ name: "A", count: 90, perDay: 90, spammy: true }], 1, true).includes("very chatty")).toBe(true);
    expect(describeNotifications([], 1, false).includes("Notification access")).toBe(true);
    expect(describeDns({ hosts: [{ host: "ads.x.com", count: 3, blocked: 3, app: "" }], apps: [], lookups: 3, blocked: 3, running: true, blocking: true }).includes("ads.x.com")).toBe(true);
    expect(describeRoutines([{ type: "battery_below", value: 20 }]).includes("battery below 20%")).toBe(true);
  });
});

describe("commands and tools", () => {
  const k = (s: string) => parsePhone(s) as { kind?: string; [k: string]: unknown } | null;
  it("parses", () => {
    expect(k("which apps use the most data")?.kind).toBe("guardian_data_usage");
    expect(k("which apps send the most notifications")?.kind).toBe("guardian_notifications");
    expect(k("start the network monitor")?.kind).toBe("guardian_vpn");
    expect(k("start the network monitor")?.action).toBe("start");
    expect(k("block trackers on")?.action).toBe("block_on");
    expect(k("what's unusual on my phone")?.kind).toBe("guardian_anomalies");
    const r = k("alert me when battery is below 20");
    expect(r?.kind).toBe("guardian_routine_set");
    expect(r?.type).toBe("battery_below");
    expect(r?.value).toBe(20);
    expect(k("device report")?.kind).toBe("guardian_device_report");
    expect(k("list my routines")?.kind).toBe("guardian_routines_list");
  });
  it("gates tools behind the guardian skill and asks before changes", () => {
    expect(allowedToolsFor(["guardian"]).includes("guardian_device_report")).toBe(true);
    expect(allowedToolsFor([]).includes("guardian_vpn")).toBe(false);
    expect(getTool("guardian_vpn")?.confirm).toBe("ask");
    expect(getTool("guardian_routine_set")?.confirm).toBe("ask");
    expect(getTool("guardian_device_report")?.confirm).toBe("none");
  });
});
