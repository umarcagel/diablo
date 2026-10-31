/**
 * Executes the registry's "device" tools against Diablo's local storage.
 *
 * The tool call has already been validated by the backend; it is validated
 * again here (defence in depth) and unknown tools are refused. Tools marked
 * confirm:"ask" run only after the user approves through `confirm`.
 */
import {
  getTool,
  toolResult,
  validateArgs,
  type ToolCall,
  type TraceEntry,
} from "../shared/agent-tools";
import {
  addMemory,
  addNote,
  addTask,
  completeTask,
  deleteMemory,
  findMemory,
  listNotes,
  listTasks,
  searchMemories,
  searchNotes,
  type KV,
} from "./storage/store";

export type DeviceToolContext = {
  kv: KV;
  /** Id of the user message that triggered this turn (stored as memory provenance). */
  originMessageId?: string;
  /** Ask the user to approve a gated action. Resolve true to allow. */
  confirm: (message: string) => Promise<boolean>;
  /** Tools the enabled skills allow. Anything else is refused. */
  allowedTools?: string[];
};

export type DeviceToolOutcome = { content: string; trace: TraceEntry };

const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export async function executeDeviceTool(
  call: ToolCall,
  ctx: DeviceToolContext,
): Promise<DeviceToolOutcome> {
  const fail = (error: string, summary: string): DeviceToolOutcome => ({
    content: toolResult({ ok: false, error }),
    trace: { tool: call.name, where: "device", ok: false, summary },
  });

  const spec = getTool(call.name);
  if (!spec || spec.where !== "device" || (ctx.allowedTools && !ctx.allowedTools.includes(call.name))) {
    return fail(`Tool "${call.name}" is not allowed on this device.`, `Blocked tool "${call.name}"`);
  }
  const checked = validateArgs(spec, call.arguments);
  if (!checked.ok) return fail(checked.error, `Rejected ${call.name}: ${checked.error}`);
  const a = checked.args;
  const ok = (result: Record<string, unknown>, summary: string): DeviceToolOutcome => ({
    content: toolResult({ ok: true, ...result }),
    trace: { tool: call.name, where: "device", ok: true, summary },
  });

  try {
    switch (call.name) {
      case "add_note": {
        const note = await addNote(ctx.kv, String(a.text));
        return ok({ id: note.id }, `Saved note: “${short(note.text)}”`);
      }
      case "list_notes": {
        const notes = await listNotes(ctx.kv, typeof a.limit === "number" ? a.limit : 10);
        return ok(
          { count: notes.length, notes: notes.map((n) => ({ id: n.id, text: n.text, savedAt: n.createdAt })) },
          `Looked through your notes (${notes.length})`,
        );
      }
      case "search_notes": {
        const notes = await searchNotes(ctx.kv, String(a.query));
        return ok(
          { count: notes.length, notes: notes.map((n) => ({ id: n.id, text: n.text, savedAt: n.createdAt })) },
          `Searched your notes for “${short(String(a.query), 30)}” (${notes.length} found)`,
        );
      }
      case "add_task": {
        const task = await addTask(ctx.kv, String(a.title), typeof a.due === "string" ? a.due : undefined);
        return ok({ id: task.id }, `Added task: “${short(task.title)}”`);
      }
      case "list_tasks": {
        const status = (a.status as "open" | "done" | "all" | undefined) ?? "open";
        const tasks = await listTasks(ctx.kv, status);
        return ok(
          {
            count: tasks.length,
            tasks: tasks.map((t) => ({ id: t.id, title: t.title, done: t.done, due: t.due })),
          },
          `Checked your ${status} tasks (${tasks.length})`,
        );
      }
      case "complete_task": {
        const match = await completeTask(ctx.kv, String(a.task));
        if (match.kind === "none") return fail("No open task matches that.", "No matching task found");
        if (match.kind === "many") {
          return {
            content: toolResult({
              ok: false,
              error: "More than one task matches. Ask the user which one, then use its id.",
              candidates: match.items.map((t) => ({ id: t.id, title: t.title })),
            }),
            trace: { tool: call.name, where: "device", ok: false, summary: "Several tasks matched; asking which one" },
          };
        }
        return ok({ id: match.item.id }, `Completed task: “${short(match.item.title)}”`);
      }
      case "remember": {
        const { item, duplicate } = await addMemory(ctx.kv, {
          text: String(a.fact),
          layer: a.layer === "profile" ? "profile" : "long_term",
          source: "user_command",
          origin: ctx.originMessageId,
        });
        return ok(
          { id: item.id, alreadyKnown: duplicate },
          duplicate ? "Already remembered that" : `Remembered: “${short(item.text)}”`,
        );
      }
      case "recall": {
        const items = await searchMemories(ctx.kv, typeof a.query === "string" ? a.query : undefined);
        return ok(
          {
            count: items.length,
            memories: items.slice(0, 20).map((m) => ({
              id: m.id,
              text: m.text,
              layer: m.layer,
              savedAt: m.createdAt,
              source: m.source,
            })),
          },
          `Looked through what I remember (${items.length})`,
        );
      }
      case "forget_memory": {
        const match = await findMemory(ctx.kv, String(a.memory));
        if (match.kind === "none") return fail("No remembered fact matches that.", "No matching memory found");
        if (match.kind === "many") {
          return {
            content: toolResult({
              ok: false,
              error: "More than one memory matches. Ask the user which one, then use its id.",
              candidates: match.items.map((m) => ({ id: m.id, text: m.text })),
            }),
            trace: { tool: call.name, where: "device", ok: false, summary: "Several memories matched; asking which one" },
          };
        }
        const approved = await ctx.confirm(`Forget this?\n\n“${match.item.text}”`);
        if (!approved) {
          return {
            content: toolResult({ ok: false, error: "The user declined, so nothing was deleted." }),
            trace: { tool: call.name, where: "device", ok: false, summary: "You chose to keep that memory" },
          };
        }
        await deleteMemory(ctx.kv, match.item.id);
        return ok({ id: match.item.id }, `Forgot: “${short(match.item.text)}”`);
      }
      default:
        return fail(`No device implementation for "${call.name}".`, `Tool "${call.name}" is not available`);
    }
  } catch {
    return fail("Storage failed on the device.", `Couldn't run ${call.name} (storage problem)`);
  }
}
