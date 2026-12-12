/** The short spoken briefing played after "I'm up". Pure text building, no network. */
import { formatTime } from "./alarms";

export type BriefingInput = {
  now: Date;
  label?: string;
  tasks?: string[];
  memories?: string[];
};

import { greetingFor } from "./daypart";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function buildBriefing(i: BriefingInput): string {
  const d = i.now;
  const parts = [`${greetingFor(d.getHours())}. It is ${formatTime(d.getHours(), d.getMinutes())} on ${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}.`];
  if (i.label) parts.push(`Your reminder: ${i.label}.`);
  const tasks = (i.tasks ?? []).filter(Boolean).slice(0, 3);
  if (tasks.length === 1) parts.push(`You have one open task: ${tasks[0]}.`);
  else if (tasks.length > 1) parts.push(`You have ${tasks.length} open tasks, including ${tasks.slice(0, -1).join(", ")} and ${tasks[tasks.length - 1]}.`);
  else parts.push("You have no open tasks. A clear start.");
  const mem = (i.memories ?? []).filter(Boolean)[0];
  if (mem) parts.push(`Something to keep in mind: ${mem}.`);
  parts.push("Take a sip of water, take a slow breath, and have a good day. I am here whenever you need me.");
  return parts.join(" ");
}
