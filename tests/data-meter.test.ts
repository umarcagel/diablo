import { answer, averagePerDay, between, bytes, daysWithData, lastDays, parseDataQuestion, parseDays, parsePlan, parseSize, periodEnd, periodStart, planState, planUsed, ranges, speed, ymd, type Days, type Plan } from "../shared/data-meter";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
const now = new Date(2026, 11, 23, 12, 0); // 23 Dec 2026
const MB = 1e6, GB = 1e9;
const days: Days = {
  "2026-12-23": [100 * MB, 10 * MB, 50 * MB, 5 * MB],
  "2026-12-22": [200 * MB, 20 * MB, 100 * MB, 10 * MB],
  "2026-12-10": [0, 0, 300 * MB, 30 * MB],
  "2026-11-30": [1 * GB, 0, 0, 0],
  "2026-06-01": [0, 0, 2 * GB, 0],
};

ok(Object.keys(parseDays({ "2026-12-23": [1, 2, 3, 4], bad: [1], "2026-12-24": [1], "2026-12-25": ["x", -1, 1e3, NaN] })).length === 2, "bad day entries are dropped");
ok(parseDays({ "2026-12-25": ["x", -1, 1e3, NaN] })["2026-12-25"].join() === "0,0,1000,0", "bad numbers become zero");
ok(parseDays(null) && Object.keys(parseDays("x")).length === 0, "junk gives nothing");

const r = Object.fromEntries(ranges(days, now).map((x) => [x.id, x.totals]));
ok(r.today.all === 165 * MB && r.today.wifi === 110 * MB && r.today.mobile === 55 * MB, "today adds wifi and mobile");
ok(r.yesterday.all === 330 * MB, "yesterday");
ok(r.week.all === 495 * MB, "the last 7 days include today");
ok(r.month.all === 495 * MB + 330 * MB + 1 * GB, "the last 30 days reach back to 24 Nov");
ok(r.half.all === r.month.all && r.year.all === r.month.all + 2 * GB, "6 months and the year");
ok(r.today.down === 150 * MB && r.today.up === 15 * MB, "download and upload");
ok(between(days, new Date(2026, 5, 1), new Date(2026, 5, 1)).mobile === 2 * GB, "any range");
ok(daysWithData(days, 30, now) === 4, "days with data");
ok(averagePerDay(days, 30, now) === Math.round((165 * MB + 330 * MB + 330 * MB + 1 * GB) / 4), "the average counts only days that have data");
ok(averagePerDay({}, 30, now) === 0, "no data, no average");
ok(lastDays(days, 1, now).all === r.today.all, "one day is today");

// year boundary
ok(between({ "2026-12-31": [1, 0, 0, 0], "2027-01-01": [0, 2, 0, 0] }, new Date(2026, 11, 31), new Date(2027, 0, 1)).all === 3, "ranges cross the new year");

// plan
const month: Plan = { limit: 2 * GB, period: "month", day: 5, count: "mobile" };
ok(ymd(periodStart(month, now)) === "2026-12-05" && ymd(periodEnd(month, now)) === "2027-01-04", "month plan runs from the renewal day");
ok(ymd(periodStart(month, new Date(2026, 11, 3))) === "2026-11-05", "before the renewal day it is last month's period");
ok(ymd(periodStart({ ...month, period: "week" }, now)) === "2026-12-17" && ymd(periodStart({ ...month, period: "day" }, now)) === "2026-12-23", "week and day plans");
ok(planUsed(days, month, now) === 55 * MB + 110 * MB + 330 * MB, "mobile only counts mobile");
ok(planUsed(days, { ...month, count: "all" }, now) === 165 * MB + 330 * MB + 330 * MB, "or everything");
const st = planState(days, month, now);
ok(st.used === 495 * MB && st.left === 2 * GB - 495 * MB && st.percent === 25, "plan state");
ok(st.daysLeft === 12 && !st.willPass, "days left and projection");
const tight = planState(days, { ...month, limit: 600 * MB }, now);
ok(tight.willPass && tight.percent === 83, "it warns when the pace would pass the limit");
ok(!planState(days, { ...month, limit: 100 * MB }, now).willPass, "already passed is not a projection");
ok(parsePlan({ limit: 0 }) === null && parsePlan(null) === null && parsePlan({ limit: 5, day: 99, period: "x" })?.day === 28, "plan parsing");

// words
ok(bytes(0) === "0 B" && bytes(999) === "999 B" && bytes(1500) === "2 KB" && bytes(2.5e6) === "2.5 MB" && bytes(120e6) === "120 MB" && bytes(1.234e9) === "1.23 GB", "sizes in words");
ok(speed(1.2e6) === "1.2 MB/s", "speed in words");
ok(parseSize("2 GB") === 2e9 && parseSize("500mb") === 5e8 && parseSize("1.5g") === 1.5e9 && parseSize("750") === 7.5e8 && parseSize("abc") === null && parseSize("0") === null, "typed sizes");

// questions
const q = (t: string) => parseDataQuestion(t);
ok(q("how much data did I use today")?.range === "today" && q("how much data have I used this month")?.range === "month", "today and month");
ok(q("how much wifi data did I use yesterday")?.range === "yesterday" && q("how much wifi data did I use yesterday")?.only === "wifi", "wifi yesterday");
ok(q("mobile data usage this week")?.only === "mobile" && q("mobile data usage this week")?.range === "week", "mobile this week");
ok(q("how much data is left")?.range === "plan" && q("what is my daily average data usage")?.range === "average" && q("how much internet did I use this year")?.range === "year" && q("data usage in the last six months")?.range === "half", "plan, average, year, six months");
ok(q("what is the time") === null && q("delete my data") === null && q("turn off mobile data") === null && q("my data is private") === null && q("how much space is left on my phone") === null, "other sentences are not data questions");

// answers
ok(/165 MB today: Wi-Fi 110 MB, mobile data 55 MB/.test(answer({ range: "today" }, days, null, now)), "answer for today");
ok(/On mobile data you used 55 MB today/.test(answer({ range: "today", only: "mobile" }, days, null, now)), "answer for mobile only");
ok(/not set a data plan/.test(answer({ range: "plan" }, days, null, now)), "no plan asks to set one");
ok(/25%/.test(answer({ range: "plan" }, days, month, now)), "plan answer");
ok(/not counted anything yet/.test(answer({ range: "today" }, {}, null, now)), "nothing counted yet");
process.exit(bad ? 1 : 0);
