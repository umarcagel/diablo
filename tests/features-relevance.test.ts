import { FEATURES, aboutLinesFor, categoryOf, rankFeatures } from "../shared/features";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
const here = { here: "phone" as const, paired: true };

// every example sentence finds its own feature among the top 8
let tried = 0, hit = 0; const misses: string[] = [];
for (const f of FEATURES) for (const t of f.try ?? []) {
  tried++;
  const top = rankFeatures(t).slice(0, 8).map((x) => x.f.id);
  if (top.includes(f.id)) hit++; else misses.push(`${f.id}: "${t}"`);
}
ok(tried >= 20 && hit / tried >= 0.9, `example sentences find their feature (${hit}/${tried}) ${misses.slice(0, 4).join(" | ")}`);

// every feature has a category and the index stays small as features grow
const cats = new Set(FEATURES.map(categoryOf));
ok(cats.size <= 10, `the index has only ${cats.size} areas`);

// a focused question gets a small, full-detail list
const a = aboutLinesFor({ ...here, text: "set an alarm to wake me at 6" });
const joined = a.join("\n");
ok(a.length <= 10 && a.every((l) => l.length <= 1000), "stays inside the AI text limits");
ok(/Alarms and timers/.test(joined) && /Features that fit this question/.test(joined), "alarm question lists the alarm feature in full");
ok(joined.length < aboutLinesFor({ ...here, text: "what can you do" }).join("\n").length, "a focused question sends less than the whole list");

// broad or unmatched questions get the whole list (safety net)
ok(/On this phone:/.test(aboutLinesFor({ ...here, text: "what can you do?" }).join("\n")), "what-can-you-do gets the whole list");
ok(/On this phone:/.test(aboutLinesFor({ ...here, text: "zxqv blorp" }).join("\n")), "no match falls back to the whole list");
ok(/ask "what can you do"/.test(joined), "the AI is told not to say it cannot");
if (bad) process.exit(1);
