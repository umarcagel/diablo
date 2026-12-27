import { MAX_STEPS, finishText, isResumeJob, isStopJob, planJob, planText, resumable, splitSteps, type JobState } from "../shared/planner";
import { routeOf } from "../shared/routes";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
const steps = (t: string) => planJob(t)?.steps ?? null;
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

ok(eq(steps("set an alarm for 7am, then remind me to call Sam at 5, then tell me the weather"), ["set an alarm for 7am", "remind me to call Sam at 5", "tell me the weather"]), "'then' splits a request into its steps");
ok(eq(steps("first open my notes then add a note buy milk and finally tell me the time"), ["open my notes", "add a note buy milk", "tell me the time"]), "first / then / finally are understood");
ok(eq(steps("1. check my battery\n2. tidy my downloads\n3. back up to drive"), ["check my battery", "tidy my downloads", "back up to drive"]), "a numbered list is a plan");
ok(eq(steps("- check my battery\n- tidy my downloads"), ["check my battery", "tidy my downloads"]), "a bulleted list is a plan");
ok(eq(steps("set an alarm for 6 and after that set a timer for 10 minutes"), ["set an alarm for 6", "set a timer for 10 minutes"]), "'after that' splits too");
for (const t of ["what's the time", "remind me to buy salt and sugar", "if it rains then remind me to take an umbrella", "tell Sam \"call me then\"", "Tom and Jerry then and now", "yes then", "play music"]) ok(planJob(t) === null, `one request, never split: ${t}`);
ok(planJob(Array.from({ length: MAX_STEPS + 1 }, (_, i) => `do thing number ${i}`).join(", then ")) === null, `more than ${MAX_STEPS} steps is left to the AI as one request`);
ok(planJob("x".repeat(800) + ", then " + "y".repeat(10)) === null && splitSteps("") .length === 0, "very long or empty text is never split");
ok(planJob("set a timer for 10 minutes and then tell me the time") !== null && routeOf("set a timer for 10 minutes and then tell me the time") === "job", "the example reaches the job handler");
ok(routeOf("carry on with the job") === "job" && isResumeJob("resume the plan") && !isResumeJob("resume my music"), "carry on / resume is recognised");
ok(isStopJob("stop the plan") && isStopJob("cancel the job") && !isStopJob("stop") && !isStopJob("stop the music"), "stopping the plan is recognised, a plain stop is left to Stop");
const t = planText(["a b", "c d"]);
ok(/2 steps/.test(t) && /1\. a b/.test(t) && /Stop/.test(t), "the plan is shown first with a numbered list");

const job: JobState = { id: "j", at: 1000, steps: ["a b", "c d", "e f"], done: 1, status: "running" };
ok(resumable(job, 2000) && !resumable({ ...job, done: 3 }, 2000) && !resumable({ ...job, status: "finished" }, 2000) && !resumable(job, 1000 + 7 * 3_600_000) && !resumable(null), "only an unfinished, recent job can be carried on");
ok(/Finished all 3 steps/.test(finishText({ ...job, status: "finished", done: 3 })) && /Stopped after step 1 of 3/.test(finishText({ ...job, status: "stopped" })), "the end is reported plainly");
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
