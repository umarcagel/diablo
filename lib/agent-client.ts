/**
 * Phone-side driver of the typed action loop.
 *
 * Calls the backend step endpoint, runs any device tools it asks for, sends
 * the results back, and repeats until there is a final answer. Reports
 * progress so the UI can show what Diablo is doing, enforces a step budget,
 * and turns failures into readable messages.
 */
import type {
  AgentStepResult,
  ToolCall,
  TraceEntry,
  WireMessage,
} from "../shared/agent-tools";
import { executeDeviceTool, type DeviceToolContext } from "./device-tools";

export type StepFn = (input: {
  messages: WireMessage[];
  context?: {
    timezone?: string;
    memoryLines?: string[];
    allowedTools?: string[];
    skillLines?: string[];
    personaLines?: string[];
  };
}) => Promise<AgentStepResult>;

export type AgentTurnResult = {
  text: string;
  trace: TraceEntry[];
  steps: number;
  /** The device tool calls that ran this turn (used to learn shortcuts). */
  executed: Array<{ name: string; arguments: string; ok: boolean }>;
};

export type AgentProgress =
  | { phase: "thinking"; step: number }
  | { phase: "tool"; step: number; label: string };

const MAX_STEPS = 6;

const TOOL_LABELS: Record<string, string> = {
  get_current_time: "Checking the time",
  calculate: "Calculating",
  add_note: "Saving a note",
  list_notes: "Looking at your notes",
  search_notes: "Searching your notes",
  add_task: "Adding a task",
  list_tasks: "Checking your tasks",
  complete_task: "Completing a task",
  remember: "Remembering that",
  recall: "Checking what I remember",
  forget_memory: "Preparing to forget that",
  set_alarm: "Setting the alarm",
  phone_call: "Preparing the call",
  phone_text: "Preparing the text",
  open_app: "Opening the app",
  navigate_to: "Opening maps",
  list_alarms: "Checking your alarms",
  cancel_alarm: "Cancelling the alarm",
  web_search: "Searching the web",
  web_fetch: "Reading the page",
};

export function deviceTimezone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export async function runAgentTurn(opts: {
  history: WireMessage[];
  step: StepFn;
  deviceContext: DeviceToolContext;
  memoryLines?: string[];
  allowedTools?: string[];
  skillLines?: string[];
  personaLines?: string[];
  onProgress?: (p: AgentProgress) => void;
  isCancelled?: () => boolean;
}): Promise<AgentTurnResult> {
  const working: WireMessage[] = [...opts.history];
  const trace: TraceEntry[] = [];
  const executed: AgentTurnResult["executed"] = [];
  const context = {
    timezone: deviceTimezone(),
    memoryLines: opts.memoryLines,
    allowedTools: opts.allowedTools,
    skillLines: opts.skillLines,
    personaLines: opts.personaLines,
  };
  const deviceContext = { ...opts.deviceContext, allowedTools: opts.allowedTools };

  for (let step = 1; step <= MAX_STEPS; step++) {
    if (opts.isCancelled?.()) throw new Error("Cancelled");
    opts.onProgress?.({ phase: "thinking", step });
    const result = await opts.step({ messages: working, context });
    working.push(...result.appended);
    trace.push(...result.trace.filter((t) => t.tool !== "-" || t.summary));

    if (result.type === "final") {
      return { text: result.text, trace, steps: step, executed };
    }

    // Run device tools one at a time, in order, and answer every call.
    for (const call of result.calls as ToolCall[]) {
      if (opts.isCancelled?.()) throw new Error("Cancelled");
      opts.onProgress?.({ phase: "tool", step, label: TOOL_LABELS[call.name] ?? "Working" });
      const outcome = await executeDeviceTool(call, deviceContext);
      trace.push(outcome.trace);
      executed.push({ name: call.name, arguments: call.arguments, ok: outcome.trace.ok });
      working.push({
        role: "tool",
        toolCallId: call.id,
        name: call.name,
        content: outcome.content,
      });
    }
  }
  throw new Error("Diablo used too many steps for that request. Try asking in a simpler way.");
}
