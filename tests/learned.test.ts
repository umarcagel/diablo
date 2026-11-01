import { describe, expect, it } from "vitest";
import { candidateFrom, matchShortcut, observe, templateOf, type Shortcut } from "../shared/learned";

const call = (name: string, args: object, ok = true) => [{ name, arguments: JSON.stringify(args), ok }];

describe("learned shortcuts", () => {
  it("turns times and durations into slots", () => {
    expect(templateOf("Wake me at 6:30am for the gym!").template).toBe("wake me at {time} for the gym");
    expect(templateOf("nap alarm for 20 minutes").slots.dur).toBe(20);
  });
  it("learns after two matching uses, then fills the new time", () => {
    const c1 = candidateFrom("wake me at 6:30 am for the gym", call("set_alarm", { time: "06:30", label: "gym" }))!;
    expect(c1).not.toBeNull();
    let list: Shortcut[] = observe([], c1);
    expect(list[0].active).toBe(false);
    expect(matchShortcut(list, "wake me at 7 am for the gym")).toBeNull();
    const c2 = candidateFrom("wake me at 7:15 am for the gym", call("set_alarm", { time: "07:15", label: "gym" }))!;
    list = observe(list, c2);
    expect(list.length).toBe(1);
    expect(list[0].active).toBe(true);
    const hit = matchShortcut(list, "wake me at 5:45 am for the gym")!;
    expect(hit.args.time).toBe("05:45");
    expect(hit.args.label).toBe("gym");
  });
  it("refuses risky, multi-step, failed or date-bound calls", () => {
    expect(candidateFrom("forget my password", call("forget_memory", { memory: "x" }))).toBeNull();
    expect(candidateFrom("wake me at 6 tomorrow", call("set_alarm", { time: "06:00", date: "2026-11-02" }))).toBeNull();
    expect(candidateFrom("wake me at 6", call("set_alarm", { time: "06:00" }, false))).toBeNull();
    expect(candidateFrom("do two things", [...call("set_alarm", { time: "06:00" }), ...call("add_task", { title: "x" })])).toBeNull();
  });
  it("does not learn when the time in the phrase does not match the call", () => {
    expect(candidateFrom("wake me at 6:30", call("set_alarm", { time: "07:00" }))).toBeNull();
  });
  it("learns fixed phrases such as a routine", () => {
    const c = candidateFrom("my gym reminder", call("add_task", { title: "Go to the gym" }))!;
    const list = observe(observe([], c), c);
    expect(matchShortcut(list, "My gym reminder!")!.args.title).toBe("Go to the gym");
  });
});
