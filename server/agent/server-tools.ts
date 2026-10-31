/**
 * Backend-executed tools. Each one is pure computation on its arguments:
 * no network, no file system, no shell, no user data.
 */
import { CalcError, evaluate, formatResult } from "../../shared/calc";

export type ServerToolContext = {
  /** The user's IANA time zone as reported by the phone. */
  timezone?: string;
  now: Date;
};

export type ServerToolOutcome = {
  ok: boolean;
  result: Record<string, unknown>;
  /** Short sentence shown to the user in the conversation. */
  summary: string;
};

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function runServerTool(
  name: string,
  args: Record<string, string | number | boolean>,
  ctx: ServerToolContext,
): ServerToolOutcome {
  switch (name) {
    case "get_current_time": {
      const requested = typeof args.timezone === "string" ? args.timezone : undefined;
      const timeZone = requested ?? ctx.timezone ?? "UTC";
      if (!isValidTimeZone(timeZone)) {
        return {
          ok: false,
          result: { ok: false, error: `Unknown time zone "${timeZone}". Use an IANA name like Africa/Lagos.` },
          summary: "Couldn't read the time (unknown time zone)",
        };
      }
      const readable = new Intl.DateTimeFormat("en-US", {
        timeZone,
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      }).format(ctx.now);
      const date = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(ctx.now);
      return {
        ok: true,
        result: { ok: true, timeZone, readable, date, utc: ctx.now.toISOString() },
        summary: `Checked the time (${timeZone})`,
      };
    }
    case "calculate": {
      const expression = String(args.expression ?? "");
      try {
        const value = formatResult(evaluate(expression));
        return {
          ok: true,
          result: { ok: true, expression, result: value },
          summary: `Calculated ${expression} = ${value}`,
        };
      } catch (error) {
        const message = error instanceof CalcError ? error.message : "Could not evaluate that";
        return {
          ok: false,
          result: { ok: false, error: message },
          summary: `Couldn't calculate: ${message}`,
        };
      }
    }
    default:
      return {
        ok: false,
        result: { ok: false, error: `No server implementation for "${name}".` },
        summary: `Tool "${name}" is not available`,
      };
  }
}
