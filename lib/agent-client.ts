import { redactSecrets } from "../shared/secrets";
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
    aboutLines?: string[];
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

// Tools without a hand-written label show their name in plain words ("copy_app_apks" -> "Copy app apks").
function humanTool(name: string): string {
  const t = String(name || "").replace(/_/g, " ").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "Working";
}

const TOOL_LABELS: Record<string, string> = {
  search_everything: "Searching your whole phone",
  unzip_file: "Opening the zip",
  zip_file: "Making the zip",
  read_document_aloud: "Getting the document ready to read",
  keep_document_as_note: "Saving it as a note",
  find_document_tasks: "Looking for tasks in the document",
  wifi_share: "Setting up Wi-Fi sharing",
  copy_app_apks: "Copying app install files",
  zip_files: "Making a zip",
  folder_size: "Measuring the folder",
  create_text_file: "Creating a text file",
  batch_rename: "Renaming files",
  device_notes: "Looking through your notes",
  organize_notes: "Sorting your notes into topics",
  copy_file: "Copying files",
  copy_files: "Copying files",
  move_files: "Moving files",
  copy_matching: "Copying files",
  move_matching: "Moving files",
  make_folder: "Making a folder",
  undo_file_move: "Undoing the move",
  get_current_time: "Checking the time",
  calculate: "Calculating",
  add_note: "Saving a note",
  read_aloud: "Starting to read aloud",
  open_pdf_maker: "Opening the pictures-to-PDF screen",
  reader_control: "Controlling the reading",
  snooze_task: "Postponing a task",
  drop_task: "Dropping a task",
  hush_reminders: "Pausing reminders",
  list_suggestions: "Checking notes for dates",
  answer_suggestion: "Updating the inbox",
  list_notes: "Looking at your notes",
  search_notes: "Searching your notes",
  read_note: "Reading a note",
  update_note: "Changing a note",
  delete_note: "Moving a note to the bin",
  add_task: "Adding a task",
  list_tasks: "Checking your tasks",
  complete_task: "Completing a task",
  remember: "Remembering that",
  recall: "Checking what I remember",
  forget_memory: "Preparing to forget that",
  share_to_phone: "Preparing to put the file on your other phone",
  share_text_to_phone: "Preparing to put that on your other phone",
  ring_other_phone: "Preparing to ring your other phone",
  pc_do: "Asking your PC",
  quiet_devices: "Changing quiet time",
  set_alarm: "Setting the alarm",
  phone_call: "Preparing the call",
  phone_text: "Preparing the text",
  open_app: "Opening the app",
  navigate_to: "Opening maps",
  list_alarms: "Checking your alarms",
  cancel_alarm: "Cancelling the alarm",
  web_search: "Searching the web",
  web_fetch: "Reading the page",
  browser_open: "Opening the page",
  browser_search: "Searching in the browser",
  browser_read: "Reading the page",
  browser_tabs: "Checking the tabs",
  browser_close: "Closing the browser",
  browser_click: "Pressing a button",
  browser_type: "Typing",
  browser_select: "Choosing an option",
  browser_scroll: "Scrolling",
  browser_back: "Changing page",
  browser_open_result: "Opening the result",
  research_sweep: "Checking several sites",
  research_extract: "Reading prices",
  research_table: "Preparing the comparison",
  research_clear: "Clearing results",
  report_create: "Making the report",
  report_open: "Opening the report",
  report_to_google: "Sending it to Google",
  messages_search: "Searching your messages",
  payments_summary: "Adding up bank alerts",
  calls_recent: "Checking your calls",
  contact_find: "Looking up a contact",
  text_now: "Sending the text",
  video_watch: "Watching the video",
  video_text: "Reading the video's text",
  video_forget: "Forgetting the videos",
};

/** Keeps only the newest page snapshot in full; older ones are replaced by a short stub so long browsing tasks stay small. */
export function compactBrowserReads(messages: WireMessage[]): WireMessage[] {
  let last = -1;
  messages.forEach((m, i) => {
    if (m.role === "tool" && m.name === "browser_read") last = i;
  });
  return messages.map((m, i) => (m.role === "tool" && m.name === "browser_read" && i !== last ? { ...m, content: "[An older page snapshot was removed to save space. Call browser_read again if you need it.]" } : m));
}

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
  aboutLines?: string[];
  onProgress?: (p: AgentProgress) => void;
  isCancelled?: () => boolean;
  /** Most model calls allowed in this turn (default 6; browsing tasks raise it). */
  maxSteps?: number;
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
    aboutLines: opts.aboutLines,
  };
  const deviceContext = { ...opts.deviceContext, allowedTools: opts.allowedTools };

  const limit = Math.max(MAX_STEPS, Math.floor(opts.maxSteps ?? MAX_STEPS));
  for (let step = 1; step <= limit; step++) {
    if (opts.isCancelled?.()) throw new Error("Cancelled");
    opts.onProgress?.({ phase: "thinking", step });
    const result = await opts.step({ messages: limit > MAX_STEPS ? compactBrowserReads(working) : working, context });
    if (opts.isCancelled?.()) throw new Error("Cancelled");
    working.push(...result.appended);
    trace.push(...result.trace.filter((t) => t.tool !== "-" || t.summary));

    if (result.type === "final") {
      return { text: result.text, trace, steps: step, executed };
    }

    // Run device tools one at a time, in order, and answer every call.
    for (const call of result.calls as ToolCall[]) {
      if (opts.isCancelled?.()) throw new Error("Cancelled");
      opts.onProgress?.({ phase: "tool", step, label: TOOL_LABELS[call.name] ?? humanTool(call.name) });
      const outcome = await executeDeviceTool(call, deviceContext);
      trace.push(outcome.trace);
      executed.push({ name: call.name, arguments: call.arguments, ok: outcome.trace.ok });
      working.push({
        role: "tool",
        toolCallId: call.id,
        name: call.name,
        content: redactSecrets(outcome.content),
      });
    }
  }
  throw new Error(`I used all ${limit} steps allowed for this request, and it is not finished yet. Say "continue" and I will carry on, or raise Effort in the menu to allow more steps.`);
}
