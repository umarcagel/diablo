import { describe, expect, it } from "vitest";
import { LOCAL_FIRST, parseOffline } from "../shared/offline";

const now = new Date(2026, 10, 1, 22, 0);
const p = (s: string) => parseOffline(s, now);
const has = (actual: object, want: Record<string, unknown>) => {
  for (const [k, v] of Object.entries(want)) expect((actual as Record<string, unknown>)[k]).toBe(v);
};

describe("offline commands", () => {
  it("sets alarms from natural phrases", () => {
    has(p("Wake me at 6:30 tomorrow"), { kind: "set_alarm", hour: 6, minute: 30, date: "2026-11-02" });
    has(p("set an alarm for 7am"), { kind: "set_alarm", hour: 7, minute: 0, repeat: "none" });
    has(p("alarm at 7.30pm every day"), { hour: 19, minute: 30, repeat: "daily" });
    has(p("alarm for 6 on weekdays"), { hour: 6, repeat: "weekdays" });
    has(p("set alarm for 6 to go running"), { hour: 6, label: "go running" });
  });
  it("sets timers and reminders by duration", () => {
    has(p("set a timer for 20 minutes"), { kind: "set_alarm", minutesFromNow: 20 });
    has(p("wake me in 2 hours"), { minutesFromNow: 120 });
    has(p("timer for half an hour"), { minutesFromNow: 30 });
    has(p("remind me in 30 minutes to call mum"), { minutesFromNow: 30, label: "call mum" });
  });
  it("lists and cancels", () => {
    expect(p("list my alarms").kind).toBe("list_alarms");
    has(p("cancel all alarms"), { kind: "cancel_alarms", which: "all" });
    has(p("delete the gym alarm"), { which: "gym" });
  });
  it("tells the time, tasks, notes, memories and sums, keeping the original wording", () => {
    expect(p("what time is it").kind).toBe("time");
    expect(p("what's the date today").kind).toBe("date");
    has(p("add a task to pay rent"), { kind: "add_task", title: "pay rent" });
    has(p("remind me to buy milk"), { kind: "add_task", title: "buy milk" });
    has(p("remember that my sister's name is Ada"), { kind: "remember", text: "my sister's name is Ada" });
    has(p("what is 12 x 5"), { kind: "calculate", expression: "12 * 5" });
  });
  it("leaves everything else to the AI", () => {
    expect(p("tell me a joke").kind).toBe("none");
    expect(p("what is the capital of France").kind).toBe("none");
    expect(p("").kind).toBe("none");
    expect(LOCAL_FIRST.includes("add_task")).toBe(false);
  });
});

import { convertUnits, dayInFuture, daysUntil, whatDayIs } from "../shared/convert";

describe("offline conversions and dates", () => {
  const n = new Date(2026, 10, 1, 22, 0);
  it("parses and converts units, temperatures and currency requests", () => {
    has(p("convert 5 km to miles"), { kind: "convert", value: 5, from: "km", to: "miles" });
    has(p("what is 150 pounds in kg"), { kind: "convert", from: "pounds", to: "kg" });
    has(p("convert 100 dollars to naira"), { kind: "currency", from: "USD", to: "NGN" });
    expect(convertUnits(100, "f", "c")).toBe("100 °F is 37.778 °C.");
    expect(convertUnits(5, "km", "mi")).toBe("5 kilometres is 3.107 miles.");
    expect(convertUnits(5, "km", "kg")).toBe(null);
  });
  it("does date arithmetic", () => {
    expect(daysUntil("christmas", n)).toBe("54 days until Friday, December 25, 2026.");
    expect(whatDayIs("25 december", n)).toBe("Friday, December 25, 2026.");
    expect(dayInFuture(10, "day", n)).toBe("In 10 days it will be Wednesday, November 11, 2026.");
    expect(daysUntil("blah", n)).toBe(null);
  });
});

import { parsePhone } from "../shared/offline";
import { DEFAULT_ENABLED_SKILLS, allowedToolsFor } from "../shared/skills";
import { getTool } from "../shared/agent-tools";
import { pickContact } from "../lib/phone-actions-pure";

describe("phone actions", () => {
  it("understands plain spoken requests", () => {
    has(parsePhone("call mum")!, { kind: "phone_call", to: "mum" });
    has(parsePhone("text Ada saying I'm running late")!, { kind: "phone_text", to: "Ada", message: "I'm running late" });
    has(parsePhone("message john: see you at 5")!, { kind: "phone_text", to: "john", message: "see you at 5" });
    has(parsePhone("open WhatsApp")!, { kind: "open_app", app: "WhatsApp" });
    has(parsePhone("navigate to Lagos airport")!, { kind: "navigate_to", place: "Lagos airport" });
    expect(parsePhone("what is the weather")).toBe(null);
  });
  it("is off by default and every phone tool needs the user's approval", () => {
    expect(DEFAULT_ENABLED_SKILLS.includes("phone")).toBe(false);
    expect(allowedToolsFor([...DEFAULT_ENABLED_SKILLS]).includes("phone_call")).toBe(false);
    expect(allowedToolsFor(["phone"]).includes("phone_text")).toBe(true);
    for (const n of ["phone_call", "phone_text", "open_app", "navigate_to"]) expect(getTool(n)?.confirm).toBe("ask");
  });
  it("picks the closest contact, preferring mobile numbers", () => {
    const list = [
      { name: "Mum Work", number: "1", type: 3 },
      { name: "Mum", number: "2", type: 2 },
      { name: "Mummy Ada", number: "3", type: 2 },
    ];
    expect(pickContact(list, "mum")!.number).toBe("2");
  });
});
