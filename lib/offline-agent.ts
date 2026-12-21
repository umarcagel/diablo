/** Runs the commands Diablo understands without internet or an AI key (see shared/offline.ts). */
import { describeAlarm, formatTime } from "../shared/alarms";
import { evaluate, formatResult } from "../shared/calc";
import { convertUnits, dayInFuture, daysUntil, whatDayIs } from "../shared/convert";
import { convertWithSavedRates } from "./currency";
import type { OfflineCommand } from "../shared/offline";
import { executeDeviceTool } from "./device-tools";
import type { PhoneCommand } from "../shared/offline";
import { logActivity, recordActivity } from "./activity";
import { cancelAlarms, createAlarm, loadAlarms, matchAlarms } from "./alarm-store";
import { alarmScheduler } from "./alarm-scheduler";
import { addMemory, addNote, addTask, type KV } from "./storage/store";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type OfflineContext = { kv: KV; confirm: (message: string) => Promise<boolean>; originMessageId?: string };

/** Returns the reply to show and speak, or null when the command is not one it can run. */
export async function runOffline(cmd: OfflineCommand, ctx: OfflineContext, now = new Date()): Promise<string | null> {
  const said = await runOfflineInner(cmd, ctx, now);
  // Alarms, tasks and notes log themselves where they are saved; plain questions are logged here.
  if (said && (cmd.kind === "time" || cmd.kind === "date" || cmd.kind === "list_alarms")) void logActivity({ tool: "clock", cat: "alarm", summary: cmd.kind === "time" ? "Told you the time" : cmd.kind === "date" ? "Told you the date" : "Listed your alarms" });
  return said;
}

async function runOfflineInner(cmd: OfflineCommand, ctx: OfflineContext, now: Date): Promise<string | null> {
  switch (cmd.kind) {
    case "set_alarm": {
      const res = await createAlarm(
        ctx.kv,
        alarmScheduler,
        { hour: cmd.hour, minute: cmd.minute, date: cmd.date, minutesFromNow: cmd.minutesFromNow, repeat: cmd.repeat, label: cmd.label },
        now,
      );
      if (!res.ok) {
        if (res.duplicate) return `You already have an alarm for ${describeAlarm(res.duplicate, now)}, so I didn't add another. Say "cancel the ${formatTime(res.duplicate.hour, res.duplicate.minute)} alarm" if you want to replace it.`;
        return res.error;
      }
      const label = res.alarm.label ? ` for “${res.alarm.label}”` : "";
      return cmd.minutesFromNow !== undefined
        ? `Done. I'll ring you at ${formatTime(res.alarm.hour, res.alarm.minute)}${label}.`
        : `Done. Alarm set for ${describeAlarm(res.alarm, now)}${label}.`;
    }
    case "list_alarms": {
      const alarms = await loadAlarms(ctx.kv);
      if (!alarms.length) return "You have no alarms set.";
      return `You have ${alarms.length} ${alarms.length === 1 ? "alarm" : "alarms"}: ${alarms.map((a) => describeAlarm(a, now) + (a.label ? ` (${a.label})` : "")).join("; ")}.`;
    }
    case "cancel_alarms": {
      const alarms = await loadAlarms(ctx.kv);
      if (!alarms.length) return "You have no alarms to cancel.";
      if (cmd.which === "all" && !(await ctx.confirm(`Cancel all ${alarms.length} of your alarms?`))) return "Okay, I left your alarms as they are.";
      const found = matchAlarms(alarms, cmd.which);
      if (found.length > 1 && cmd.which !== "all") {
        return `More than one alarm matches: ${found.map((a) => describeAlarm(a, now) + (a.label ? ` (${a.label})` : "")).join("; ")}. Tell me which one, for example by its label.`;
      }
      const gone = await cancelAlarms(ctx.kv, alarmScheduler, cmd.which);
      return gone.length ? `Cancelled ${gone.length} ${gone.length === 1 ? "alarm" : "alarms"}.` : `I couldn't find an alarm called “${cmd.which}”.`;
    }
    case "time":
      return `It's ${formatTime(now.getHours(), now.getMinutes())}.`;
    case "date":
      return `Today is ${DAYS[now.getDay()]}, ${MONTHS[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}.`;
    case "add_task": {
      const t = await addTask(ctx.kv, cmd.title);
      return `Added to your tasks: ${t.title}.`;
    }
    case "add_note": {
      const n = await addNote(ctx.kv, cmd.text);
      return `Noted: ${n.text}.`;
    }
    case "remember": {
      const { duplicate } = await addMemory(ctx.kv, { text: cmd.text, source: "user_command", origin: ctx.originMessageId });
      return duplicate ? "I already remember that." : `I'll remember that: ${cmd.text}.`;
    }
    case "convert":
      return convertUnits(cmd.value, cmd.from, cmd.to);
    case "currency":
      return convertWithSavedRates(cmd.value, cmd.from, cmd.to);
    case "days_until":
      return daysUntil(cmd.target, now);
    case "what_day":
      return whatDayIs(cmd.target, now);
    case "future_day":
      return dayInFuture(cmd.n, cmd.unit, now);
    case "calculate":
      try {
        return `${cmd.expression} = ${formatResult(evaluate(cmd.expression))}.`;
      } catch {
        return null;
      }
    default:
      return null;
  }
}

export const OFFLINE_HINT =
  "I can't reach an AI service right now. Without it I can still set alarms and timers (“wake me at 6:30”, “timer for 20 minutes”), tell the time, and add tasks, notes and memories.";

/** Runs a spoken phone action through the same confirmation flow the AI uses. Returns null to let the AI try instead. */
export async function runPhone(cmd: PhoneCommand, ctx: OfflineContext, allowedTools: string[]): Promise<string | null> {
  const { kind, ...rest } = cmd as PhoneCommand & Record<string, unknown>;
  const args: Record<string, unknown> = { ...rest };
  if (kind === "smart_find" && args.filetype) {
    args.kind = args.filetype;
    delete args.filetype;
  }
  if (kind === "set_volume") {
    args.kind = args.stream;
    delete args.stream;
  }
  const out = await executeDeviceTool({ id: "local", name: kind, arguments: JSON.stringify(args) }, { kv: ctx.kv, confirm: ctx.confirm, originMessageId: ctx.originMessageId, allowedTools });
  void recordActivity(ctx.kv, [out.trace]);
  if (!out.trace.ok && kind === "open_app" && /couldn't find/i.test(out.trace.summary)) return null;
  if (["phone_status", "find_files", "find_duplicates", "list_recycle", "space_report", "search_inside_files", "cleanup_group", "tidy_downloads", "undo_tidy", "smart_find", "file_index", "pdf_add_page_numbers", "pdf_to_images", "images_to_pdf", "text_to_pdf", "google_search", "google_backup_now", "guardian_scan_apps", "guardian_check_app", "guardian_watch_status", "guardian_phone_health", "guardian_heavy_apps", "guardian_storage_apps", "guardian_history", "guardian_data_usage", "guardian_anomalies", "guardian_routines_list", "guardian_device_report", "guardian_vpn"].includes(kind)) {
    try {
      const body = (JSON.parse(out.content) as { text?: string }).text;
      if (out.trace.ok && body) return `${out.trace.summary}\n\n${body}`;
    } catch {
      /* fall through */
    }
  }
  if (!out.trace.ok) return out.trace.summary;
  return ["phone_call", "phone_text", "open_app", "navigate_to"].includes(kind) ? `${out.trace.summary}. You take it from here.` : `${out.trace.summary}.`;
}
