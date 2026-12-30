import { describe, expect, it } from "vitest";
import { addLesson, type Lesson } from "../shared/lessons";
import { lessonAt, lessonsText, parseLessonCmd } from "../shared/lessons-chat";

let list: Lesson[] = [];
for (let i = 1; i <= 30; i++) list = addLesson(list, { id: `l${i}`, at: i, said: `alarm number ${i}`, wrong: "6 am", right: "7 am" });
describe("lessons in chat", () => {
  it("understands the commands", () => {
    expect(parseLessonCmd("show my lessons")).toEqual({ kind: "show", all: false });
    expect(parseLessonCmd("show all my lessons")).toEqual({ kind: "show", all: true });
    expect(parseLessonCmd("what have you learned from my corrections")).toEqual({ kind: "show", all: false });
    expect(parseLessonCmd("forget lesson 3")).toEqual({ kind: "forget", index: 3 });
    expect(parseLessonCmd("please delete lesson number 12")).toEqual({ kind: "forget", index: 12 });
    expect(parseLessonCmd("set an alarm for 7")).toBeNull();
    expect(parseLessonCmd("I learned a lesson today")).toBeNull();
  });
  it("lists newest first and keeps all of them", () => {
    const t = lessonsText(list);
    expect(t).toContain("I have 30 lessons");
    expect(t).toContain('1. After "alarm number 30"');
    expect(t).toContain("5 older ones are kept too");
    expect(lessonsText(list, true)).toContain('30. After "alarm number 1"');
    expect(lessonsText([])).toContain("not learned any lessons");
  });
  it("numbers match the list that was shown", () => {
    expect(lessonAt(list, 1)?.id).toBe("l30");
    expect(lessonAt(list, 30)?.id).toBe("l1");
    expect(lessonAt(list, 31)).toBeNull();
  });
});
