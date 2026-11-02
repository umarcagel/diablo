/**
 * Diablo tool registry (shared by the backend and the app).
 *
 * Safety model (strategy Phase 7, applied from day one):
 *  - Default deny: a tool the model asks for that is not in this registry is
 *    refused with a readable error; nothing is executed.
 *  - Every argument is validated against the tool's declared parameters;
 *    unknown or malformed arguments are rejected.
 *  - `where` says who executes: "server" tools run on the backend, "device"
 *    tools run on the phone against local storage.
 *  - `confirm: "ask"` tools never run until the user approves in the app.
 *  - No tool here touches the shell, files outside Diablo's own storage,
 *    other apps, messages, purchases, or the network.
 */

import type { Attachment } from "./attachments";

export type ParamType = "string" | "integer" | "number" | "boolean";

export type ParamSpec = {
  type: ParamType;
  description: string;
  required?: boolean;
  enum?: readonly string[];
  maxLength?: number;
  min?: number;
  max?: number;
};

export type ToolSpec = {
  name: string;
  description: string;
  where: "server" | "device";
  confirm: "none" | "ask";
  params: Record<string, ParamSpec>;
};

export const TOOLS: readonly ToolSpec[] = [
  {
    name: "get_current_time",
    description:
      "Get the current date and time. Use this whenever the answer depends on today's date or the time now.",
    where: "server",
    confirm: "none",
    params: {
      timezone: {
        type: "string",
        description:
          "Optional IANA time zone such as Africa/Lagos. Defaults to the user's time zone.",
        maxLength: 64,
      },
    },
  },
  {
    name: "calculate",
    description:
      "Evaluate an arithmetic expression exactly. Supports + - * / ^ % (postfix percent), parentheses, sqrt, abs, round, floor, ceil, ln, log10, sin, cos, tan, min, max, mod, pow, pi, e. Use it for any non-trivial arithmetic instead of computing in your head.",
    where: "server",
    confirm: "none",
    params: {
      expression: {
        type: "string",
        description: "The expression, for example (1250 * 12) / 4",
        required: true,
        maxLength: 200,
      },
    },
  },
  {
    name: "web_search",
    description:
      "Search the web for current information (news, facts, prices, how-tos). Returns a few results with titles, links and snippets. Use web_fetch to read one result in full.",
    where: "server",
    confirm: "none",
    params: { query: { type: "string", description: "Search words.", required: true, maxLength: 200 } },
  },
  {
    name: "web_fetch",
    description: "Read the text of one public https web page, for example a result from web_search.",
    where: "server",
    confirm: "none",
    params: { url: { type: "string", description: "Full https:// address.", required: true, maxLength: 500 } },
  },
  {
    name: "phone_call",
    description:
      "Open the phone's dialer ready to call a contact or number. The user confirms, and taps the call button themselves. Pass the name or number exactly as the user said it; the phone looks up contacts itself.",
    where: "device",
    confirm: "ask",
    params: { to: { type: "string", description: "A contact name or a phone number.", required: true, maxLength: 80 } },
  },
  {
    name: "phone_text",
    description:
      "Open the message composer with a text ready for a contact or number. The user confirms, reads it, and taps send themselves. Never include secrets in the message.",
    where: "device",
    confirm: "ask",
    params: {
      to: { type: "string", description: "A contact name or a phone number.", required: true, maxLength: 80 },
      message: { type: "string", description: "The text to prefill.", required: true, maxLength: 500 },
    },
  },
  {
    name: "open_app",
    description: "Open an app installed on the phone by its name, after the user confirms.",
    where: "device",
    confirm: "ask",
    params: { app: { type: "string", description: "The app's name, e.g. WhatsApp.", required: true, maxLength: 60 } },
  },
  {
    name: "navigate_to",
    description: "Open a map search or directions for a place, after the user confirms.",
    where: "device",
    confirm: "ask",
    params: { place: { type: "string", description: "A place name or address.", required: true, maxLength: 160 } },
  },
  {
    name: "add_note",
    description: "Save a short note on the user's phone when they ask you to note something down.",
    where: "device",
    confirm: "none",
    params: {
      text: { type: "string", description: "The note text.", required: true, maxLength: 2000 },
    },
  },
  {
    name: "list_notes",
    description: "List the user's most recent notes.",
    where: "device",
    confirm: "none",
    params: {
      limit: { type: "integer", description: "How many notes (default 10).", min: 1, max: 30 },
    },
  },
  {
    name: "search_notes",
    description: "Search the user's notes for a word or phrase.",
    where: "device",
    confirm: "none",
    params: {
      query: { type: "string", description: "Words to look for.", required: true, maxLength: 200 },
    },
  },
  {
    name: "add_task",
    description: "Add an item to the user's personal task list.",
    where: "device",
    confirm: "none",
    params: {
      title: { type: "string", description: "What needs doing.", required: true, maxLength: 300 },
      due: {
        type: "string",
        description: "Optional due date or time as the user said it, e.g. 'tomorrow 9am'.",
        maxLength: 40,
      },
    },
  },
  {
    name: "list_tasks",
    description: "List the user's tasks.",
    where: "device",
    confirm: "none",
    params: {
      status: {
        type: "string",
        description: "Which tasks to show (default open).",
        enum: ["open", "done", "all"],
      },
    },
  },
  {
    name: "complete_task",
    description:
      "Mark a task as done. Identify it with the id from list_tasks, or with words from its title.",
    where: "device",
    confirm: "none",
    params: {
      task: {
        type: "string",
        description: "Task id or words from the title.",
        required: true,
        maxLength: 300,
      },
    },
  },
  {
    name: "set_alarm",
    description:
      "Set a talking alarm or timer on the user's phone. Give either time (24-hour HH:MM in the user's local time, e.g. 06:30) or minutes_from_now (for timers). Use repeat for daily or weekday alarms. Confirm the time back to the user.",
    where: "device",
    confirm: "none",
    params: {
      time: { type: "string", description: "Local time as HH:MM in 24-hour format, e.g. 07:30.", maxLength: 8 },
      date: { type: "string", description: "Optional date YYYY-MM-DD for a one-off alarm. Defaults to the next time that clock time occurs.", maxLength: 10 },
      minutes_from_now: { type: "integer", description: "Use instead of time for timers, e.g. 20.", min: 1, max: 1440 },
      label: { type: "string", description: "What the alarm is for, e.g. gym or call mum.", maxLength: 80 },
      repeat: { type: "string", description: "none (default), daily or weekdays.", enum: ["none", "daily", "weekdays"] },
    },
  },
  {
    name: "list_alarms",
    description: "List the user's alarms and timers.",
    where: "device",
    confirm: "none",
    params: {},
  },
  {
    name: "cancel_alarm",
    description: "Cancel an alarm. Identify it by id from list_alarms, by words from its label, or pass 'all'.",
    where: "device",
    confirm: "none",
    params: {
      alarm: { type: "string", description: "Alarm id, label words, or 'all'.", required: true, maxLength: 80 },
    },
  },
  {
    name: "remember",
    description:
      "Store a durable fact about the user in long-term memory. Only call this when the user explicitly asks you to remember something (for example 'remember that...'), never on your own guess.",
    where: "device",
    confirm: "none",
    params: {
      fact: {
        type: "string",
        description: "The fact, written as a short standalone sentence.",
        required: true,
        maxLength: 500,
      },
      layer: {
        type: "string",
        description:
          "'profile' for stable preferences and device constraints, 'long_term' for facts, decisions and projects (default).",
        enum: ["profile", "long_term"],
      },
    },
  },
  {
    name: "recall",
    description:
      "Look through what Diablo remembers about the user. Use it when the user asks what you remember, or before answering something personal that memory may cover. Omit the query to list everything.",
    where: "device",
    confirm: "none",
    params: {
      query: { type: "string", description: "Optional words to search for.", maxLength: 200 },
    },
  },
  {
    name: "forget_memory",
    description:
      "Delete one remembered fact when the user asks you to forget it. The app asks the user to confirm before anything is deleted.",
    where: "device",
    confirm: "ask",
    params: {
      memory: {
        type: "string",
        description: "The memory id (from recall) or words from the memory to delete.",
        required: true,
        maxLength: 300,
      },
    },
  },
];

const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

export function getTool(name: string): ToolSpec | undefined {
  return BY_NAME.get(name);
}

/** JSON-schema function definitions in the OpenAI/OpenRouter tool format. */
export function toToolDefinitions(
  specs: readonly ToolSpec[] = TOOLS,
  options: { simple?: boolean; allowed?: readonly string[] } = {},
) {
  const visible = options.allowed ? specs.filter((s) => options.allowed!.includes(s.name)) : specs;
  return visible.map((spec) => {
    const properties: Record<string, unknown> = {};
    const required: string[] = [];
    for (const [key, p] of Object.entries(spec.params)) {
      const prop: Record<string, unknown> = { type: p.type, description: p.description };
      if (p.enum) prop.enum = p.enum;
      // Some providers (Gemini) reject extra JSON-schema keywords; our own
      // validateArgs enforces the limits either way.
      if (!options.simple) {
        if (p.maxLength !== undefined) prop.maxLength = p.maxLength;
        if (p.min !== undefined) prop.minimum = p.min;
        if (p.max !== undefined) prop.maximum = p.max;
      }
      properties[key] = prop;
      if (p.required) required.push(key);
    }
    return {
      type: "function" as const,
      function: {
        name: spec.name,
        description: spec.description,
        parameters: options.simple
          ? { type: "object", properties, required }
          : { type: "object", properties, required, additionalProperties: false },
      },
    };
  });
}

export type ArgsResult =
  | { ok: true; args: Record<string, string | number | boolean> }
  | { ok: false; error: string };

/** Parse and validate the JSON arguments string the model produced. */
export function validateArgs(spec: ToolSpec, rawArguments: string): ArgsResult {
  let parsed: unknown;
  const trimmed = (rawArguments ?? "").trim();
  if (!trimmed) parsed = {};
  else {
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: "Arguments were not valid JSON." };
    }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: "Arguments must be a JSON object." };
  }
  const input = parsed as Record<string, unknown>;
  const args: Record<string, string | number | boolean> = {};

  for (const key of Object.keys(input)) {
    if (!(key in spec.params)) return { ok: false, error: `Unknown argument "${key}".` };
  }
  for (const [key, p] of Object.entries(spec.params)) {
    const value = input[key];
    if (value === undefined || value === null) {
      if (p.required) return { ok: false, error: `Missing required argument "${key}".` };
      continue;
    }
    switch (p.type) {
      case "string": {
        if (typeof value !== "string") return { ok: false, error: `"${key}" must be text.` };
        const s = value.trim();
        if (p.required && !s) return { ok: false, error: `"${key}" must not be empty.` };
        if (p.maxLength !== undefined && s.length > p.maxLength)
          return { ok: false, error: `"${key}" is longer than ${p.maxLength} characters.` };
        if (p.enum && !p.enum.includes(s))
          return { ok: false, error: `"${key}" must be one of: ${p.enum.join(", ")}.` };
        if (s) args[key] = s;
        break;
      }
      case "integer":
      case "number": {
        if (typeof value !== "number" || !Number.isFinite(value))
          return { ok: false, error: `"${key}" must be a number.` };
        if (p.type === "integer" && !Number.isInteger(value))
          return { ok: false, error: `"${key}" must be a whole number.` };
        if (p.min !== undefined && value < p.min)
          return { ok: false, error: `"${key}" must be at least ${p.min}.` };
        if (p.max !== undefined && value > p.max)
          return { ok: false, error: `"${key}" must be at most ${p.max}.` };
        args[key] = value;
        break;
      }
      case "boolean": {
        if (typeof value !== "boolean") return { ok: false, error: `"${key}" must be true or false.` };
        args[key] = value;
        break;
      }
    }
  }
  return { ok: true, args };
}

// ---------------------------------------------------------------------------
// Wire format shared by the app and the backend agent endpoint.

export type ToolCall = {
  id: string;
  name: string;
  arguments: string;
  /** Provider-specific proof the model attaches to a tool call (Gemini thought signature); echoed back unchanged. */
  signature?: string;
};

export type WireMessage =
  | { role: "user"; content: string; attachments?: Attachment[] }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export type TraceEntry = {
  tool: string;
  where: "server" | "device";
  ok: boolean;
  /** Short, human readable description for the conversation view. */
  summary: string;
};

export type AgentStepResult =
  | {
      type: "final";
      text: string;
      model: string;
      appended: WireMessage[];
      trace: TraceEntry[];
    }
  | {
      type: "device_tools";
      calls: ToolCall[];
      model: string;
      appended: WireMessage[];
      trace: TraceEntry[];
    };

export function toolResult(value: Record<string, unknown>): string {
  return JSON.stringify(value);
}
