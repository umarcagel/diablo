import { calc, checkClaims, checkSums, selfCheck, withChecks } from "../shared/self-check";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

ok(calc([2, 3, 4], ["+", "×"]) === 14 && calc([10, 4], ["/"]) === 2.5 && calc([5, 0], ["/"]) === null, "sums follow the usual order and never divide by zero");
for (const t of ["12 × 8 = 96", "1,200 + 300 = 1,500", "5.5 + 2.25 = 7.75", "15% of 240 is 36", "10/4 = 2.5", "In 2024 - 2020 = 4 years", "Call 555-123 = fine", "2 + 3 × 4 = 14", "Result: 7 - 2 - 1 = 4"]) ok(checkSums(t).length === 0, `right or not a sum, left alone: ${t}`);
ok(checkSums("12 × 8 = 98")[0]?.note === "12 × 8 = 96, not 98", "a wrong product is caught with the right answer");
ok(checkSums("The total is 15 + 27 = 42 and 100 - 30 = 80").length === 1, "only the wrong sum of two is flagged");
ok(checkSums("2 + 3 × 4 = 20")[0]?.note.includes("14"), "the order of working is respected");
ok(checkSums("15% of 240 is 40")[0]?.note === "15% of 240 is 36, not 40", "a wrong percentage is caught");

for (const t of ["I've set an alarm for 7am.", "Done! I saved the note.", "Your alarm is set for 6:30.", "I sent the message to Sam.", "I have deleted all the files."]) ok(checkClaims(t, []).length === 1, `an action claimed with nothing done is flagged: ${t}`);
for (const t of ["I can set an alarm if you like.", "Would you like me to set an alarm?", "I added up the numbers: it's 42.", "To set an alarm, say 'set alarm 7am'.", "Paris is the capital of France."]) ok(checkClaims(t, []).length === 0, `not a claim, left alone: ${t}`);
ok(checkClaims("I've set an alarm for 7am.", [{ tool: "alarm" }]).length === 0, "when an action really ran, the claim stands");

const r = withChecks("I set an alarm. 12 × 8 = 98", []);
ok(r.text.startsWith("I set an alarm. 12 × 8 = 98\n\n") && /Careful:/.test(r.text) && /Correction: 12 × 8 = 96/.test(r.text), "the AI's words stay as they were and the lines are added under them");
ok(withChecks("All good.", []).text === "All good." && selfCheck("", []).lines.length === 0, "a clean answer is returned untouched");
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
