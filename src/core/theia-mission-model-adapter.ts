import type { MissionDefinition, MissionMessage, MissionModel, MissionModelTurn, MissionToolCall } from "./mission-agent-loop";

export interface TheiaLanguageModel {
  readonly id: string;
  readonly vendor?: string;
  readonly status: { readonly status: "ready" | "unavailable"; readonly message?: string };
  request(request: {
    readonly sessionId: string;
    readonly requestId: string;
    readonly agentId: string;
    readonly response_format: { readonly type: "json_object" };
    readonly messages: readonly { readonly actor: "system" | "user" | "ai"; readonly type: "text"; readonly text: string }[];
  }, cancellationToken?: unknown): Promise<unknown>;
}

export interface TheiaCancellationSource {
  readonly token: unknown;
  cancel(): void;
  dispose(): void;
}

export interface TheiaMissionModelAdapterOptions {
  readonly model: TheiaLanguageModel;
  readonly sessionId: string;
  readonly createCancellationSource: () => TheiaCancellationSource;
  readonly createRequestId?: () => string;
  readonly agentId?: string;
  readonly allowDelegation?: boolean;
  readonly rolePrompt?: string;
}

const TOOL_NAMES = new Set([
  "breezy_list_files",
  "breezy_read_file",
  "breezy_write_file",
  "breezy_run_command",
  "breezy_delegate_tasks",
]);

const SYSTEM_PROMPT = `You are the model adapter for Breezy Harness missions.
Return exactly one JSON object and no Markdown or surrounding text.
Allowed shapes:
{"kind":"tool_calls","calls":[{"id":"unique-call-id","name":"breezy_list_files|breezy_read_file|breezy_write_file|breezy_run_command","arguments":{}}]}
{"kind":"final","summary":"What was accomplished and what evidence supports it."}
{"kind":"needs_input","question":"The specific information needed from the user."}
Never claim a tool ran unless a tool result appears in the conversation.
Tool calls are proposals only. Breezy Core checks permissions and executes them.
Never ask the provider to execute tools itself. Never invent tool results.\nFor breezy_run_command, only request exact diagnostics, read-only Git inspection (status --short, diff --stat, diff --check, log -5 --oneline), or a declared package script named test, build, typecheck, lint, or check. Do not request installs, arbitrary shell commands, command chaining, or additional arguments. When a project check exits nonzero, use its returned output to diagnose and fix the issue; never claim the check passed unless the Runner reports exit code zero.`;

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return value as Record<string, unknown>;
}

function parseTurn(value: unknown, allowDelegation: boolean): MissionModelTurn {
  const turn = asRecord(value, "Model response");
  if (turn.kind === "final") {
    if (typeof turn.summary !== "string" || !turn.summary.trim()) throw new Error("Model final response requires a summary.");
    return { kind: "final", summary: turn.summary };
  }
  if (turn.kind === "needs_input") {
    if (typeof turn.question !== "string" || !turn.question.trim()) throw new Error("Model input request requires a question.");
    return { kind: "needs_input", question: turn.question };
  }
  if (turn.kind === "tool_calls" && Array.isArray(turn.calls) && turn.calls.length > 0) {
    const calls: MissionToolCall[] = turn.calls.map((item, index) => {
      const call = asRecord(item, `Tool call ${index + 1}`);
      if (typeof call.id !== "string" || !call.id.trim() || call.id.length > 128) {
        throw new Error("Every tool call requires a valid ID.");
      }
      if (typeof call.name !== "string" || !TOOL_NAMES.has(call.name)
        || (call.name === "breezy_delegate_tasks" && !allowDelegation)) {
        throw new Error("The model requested an unsupported Breezy tool.");
      }
      const args = typeof call.arguments === "string" ? JSON.parse(call.arguments) as unknown : call.arguments;
      return { id: call.id, name: call.name, arguments: asRecord(args, "Tool arguments") };
    });
    return { kind: "tool_calls", calls };
  }
  throw new Error("The model returned an unsupported mission response. No tool was executed.");
}

async function readResponse(response: unknown): Promise<unknown> {
  const record = asRecord(response, "Theia language-model response");
  if ("parsed" in record) return record.parsed;
  if (typeof record.text === "string") return JSON.parse(record.text);
  if (record.stream && typeof (record.stream as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] === "function") {
    let text = "";
    for await (const part of record.stream as AsyncIterable<unknown>) {
      const item = asRecord(part, "Theia model stream part");
      if (typeof item.content === "string") text += item.content;
    }
    if (!text.trim()) throw new Error("The selected Theia model returned an empty response.");
    return JSON.parse(text);
  }
  if (typeof record.content === "string") return JSON.parse(record.content);
  throw new Error("The selected Theia model returned no textual mission response.");
}

/** Uses the exact configured Theia model. It deliberately sends no provider tool handlers:
 * all tool proposals return to the bounded Core loop before any side effect can occur. */
export function createTheiaMissionModelAdapter(options: TheiaMissionModelAdapterOptions): MissionModel {
  if (!options.model || options.model.status?.status !== "ready") {
    throw new Error("The selected Theia model is not ready.");
  }
  if (!options.sessionId.trim()) throw new Error("A Theia chat session ID is required.");
  const createRequestId = options.createRequestId ?? (() => globalThis.crypto.randomUUID());
  const allowDelegation = options.allowDelegation === true;
  const baseSystemPrompt = allowDelegation
    ? SYSTEM_PROMPT.replace("breezy_run_command", "breezy_run_command|breezy_delegate_tasks")
    : SYSTEM_PROMPT;
  const systemPrompt = baseSystemPrompt
    + (options.rolePrompt ? `\n${options.rolePrompt}` : "")
    + (allowDelegation
      ? `\nYou are the lead agent in a team. You may delegate independent subtasks using exactly this tool call: {"kind":"tool_calls","calls":[{"id":"unique-id","name":"breezy_delegate_tasks","arguments":{"tasks":[{"id":"short-unique-id","title":"Task title","objective":"Specific bounded task"}]}}]}. Delegate only genuinely independent work, with 1-8 tasks. Do not ask workers to modify the same files. Wait for worker results, then inspect and synthesize them. You remain responsible for the final answer and must not claim worker results before they return.`
      : "");

  return Object.freeze({
    async next(input: { mission: MissionDefinition; history: readonly MissionMessage[]; redirect?: string; signal: AbortSignal }): Promise<MissionModelTurn> {
      if (input.signal.aborted) throw new Error("Mission model request was cancelled.");
      const source = options.createCancellationSource();
      const abort = () => source.cancel();
      input.signal.addEventListener("abort", abort, { once: true });
      try {
        const messages = [
          { actor: "system" as const, type: "text" as const, text: systemPrompt },
          { actor: "user" as const, type: "text" as const, text: `Mission: ${input.mission.title}\nObjective: ${input.mission.objective}` },
          ...input.history.map(message => ({
            actor: message.role === "assistant" ? "ai" as const : "user" as const,
            type: "text" as const,
            text: message.role === "tool"
              ? `Tool result (${message.toolCallId ?? "unknown"}):\n${message.content}`
              : message.content,
          })),
          ...(input.redirect ? [{ actor: "user" as const, type: "text" as const, text: `Developer redirect: ${input.redirect}` }] : []),
        ];
        const response = await options.model.request({
          sessionId: options.sessionId,
          requestId: createRequestId(),
          agentId: options.agentId ?? "Breezy",
          response_format: { type: "json_object" },
          messages,
        }, source.token);
        if (input.signal.aborted) throw new Error("Mission model request was cancelled.");
        return parseTurn(await readResponse(response), allowDelegation);
      } finally {
        input.signal.removeEventListener("abort", abort);
        source.dispose();
      }
    },
  });
}
