/**
 * Repeat rules that depend on the calendar, such as "the last Saturday of every month".
 * Pure logic (no React Native). The phone's alarm code (AlarmStore.kt) follows exactly the same rules.
 *
 * A rule is stored in the alarm's `repeat` text:
 *   monthly-last-6        the last Saturday (0 = Sunday ... 6 = Saturday)
 *   monthly-nth-2-1       the 2nd Monday (n is 1 to 4)
 *   monthly-day-15        the 15th (the last day of a shorter month)
 *   monthly-lastday       the last day of the month
 */
export type MonthlyRule =
  | { kind: "last"; dow: number }
  | { kind: "nth"; n: number; dow: number }
  | { kind: "day"; day: number }
  | { kind: "lastday" };

export const DOW_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const DOW_WORDS: Record<string, number> = {
  sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3, thursday: 4, thu: 4, thur: 4, thurs: 4, friday: 5, fri: 5, saturday: 6, sat: 6,
};
const NTH_WORDS: Record<string, number> = { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4 };
const MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function ruleToRepeat(r: MonthlyRule): `monthly-${string}` {
  if (r.kind === "last") return `monthly-last-${r.dow}`;
  if (r.kind === "nth") return `monthly-nth-${r.n}-${r.dow}`;
  if (r.kind === "day") return `monthly-day-${r.day}`;
  return "monthly-lastday";
}

/** The rule inside a repeat text, or null when it is not a valid monthly rule. */
export function repeatToRule(text: string): MonthlyRule | null {
  let m = /^monthly-last-([0-6])$/.exec(text);
  if (m) return { kind: "last", dow: Number(m[1]) };
  m = /^monthly-nth-([1-4])-([0-6])$/.exec(text);
  if (m) return { kind: "nth", n: Number(m[1]), dow: Number(m[2]) };
  m = /^monthly-day-(\d{1,2})$/.exec(text);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 31) return { kind: "day", day: Number(m[1]) };
  if (text === "monthly-lastday") return { kind: "lastday" };
  return null;
}
export const isMonthly = (text: string): boolean => repeatToRule(text) !== null;

/** Understands plain words: "last Saturday", "the second Monday", "15th", "day 3", "last day", "end of the month". */
export function parseMonthlyPhrase(input: string): MonthlyRule | null {
  const t = input.toLowerCase().replace(/[,.]/g, " ").replace(/\b(of|on|the|every|each|a|per)\b/g, " ").replace(/\bmonth(ly)?\b/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (/^(last day|end|end month|month end|final day)$/.test(t)) return { kind: "lastday" };
  let m = /^(last|final) ([a-z]+)$/.exec(t);
  if (m && DOW_WORDS[m[2]] !== undefined) return { kind: "last", dow: DOW_WORDS[m[2]] };
  m = /^([a-z0-9]+) ([a-z]+)$/.exec(t);
  if (m && NTH_WORDS[m[1]] !== undefined && DOW_WORDS[m[2]] !== undefined) return { kind: "nth", n: NTH_WORDS[m[1]], dow: DOW_WORDS[m[2]] };
  m = /^(?:day )?(\d{1,2})(?:st|nd|rd|th)?$/.exec(t);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 31) return { kind: "day", day: Number(m[1]) };
  return null;
}

export const daysInMonth = (year: number, month: number): number => new Date(year, month + 1, 0).getDate();

/** The day of the month (1 to 31) the rule falls on in that month (month 0 = January). */
export function dayOfMonth(rule: MonthlyRule, year: number, month: number): number {
  const last = daysInMonth(year, month);
  if (rule.kind === "lastday") return last;
  if (rule.kind === "day") return Math.min(rule.day, last);
  if (rule.kind === "last") {
    const lastDow = new Date(year, month, last).getDay();
    return last - ((lastDow - rule.dow + 7) % 7);
  }
  const firstDow = new Date(year, month, 1).getDay();
  return 1 + ((rule.dow - firstDow + 7) % 7) + 7 * (rule.n - 1);
}

/** The next time after `now` the rule rings at hour:minute. */
export function nextMonthly(rule: MonthlyRule, hour: number, minute: number, now: Date): Date {
  for (let i = 0; i < 14; i++) {
    const first = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const d = new Date(first.getFullYear(), first.getMonth(), dayOfMonth(rule, first.getFullYear(), first.getMonth()), hour, minute, 0, 0);
    if (d.getTime() > now.getTime()) return d;
  }
  return new Date(now.getTime() + 24 * 3600_000);
}

/** The next few ring dates, for showing the person that the rule does what they meant. */
export function upcomingMonthly(rule: MonthlyRule, hour: number, minute: number, now: Date, count = 3): Date[] {
  const out: Date[] = [];
  let from = now;
  for (let i = 0; i < count; i++) {
    const d = nextMonthly(rule, hour, minute, from);
    out.push(d);
    from = d;
  }
  return out;
}

export function describeRule(rule: MonthlyRule): string {
  if (rule.kind === "last") return `the last ${DOW_NAMES[rule.dow]} of every month`;
  if (rule.kind === "nth") return `the ${["first", "second", "third", "fourth"][rule.n - 1]} ${DOW_NAMES[rule.dow]} of every month`;
  if (rule.kind === "day") return `day ${rule.day} of every month`;
  return "the last day of every month";
}

/** "Sat 26 Dec" */
export const shortDate = (d: Date): string => `${DOW_NAMES[d.getDay()].slice(0, 3)} ${d.getDate()} ${MON3[d.getMonth()]}`;
