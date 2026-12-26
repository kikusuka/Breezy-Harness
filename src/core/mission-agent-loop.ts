import { createDurableRunCoordinator, type DurableRunCoordinator, type RunEventJournal } from "./durable-run-coordinator";
import type { RunEvidence, RunSnapshot } from "./run-lifecycle";
import { recoverMissionExecution } from "./mission-recovery";

export interface MissionDefinition {
  readonly id: string;
  readonly title: string;
  readonly objective: string;
  readonly configRevision?: number;
}
export interface MissionToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: unknown;
}
export type MissionModelTurn =
  | { readonly kind: "tool_calls"; readonly calls: readonly MissionToolCall[] }
  | { readonly kind: "final"; readonly summary: string }
  | { readonly kind: "needs_input"; readonly question: string };
export interface MissionMessage {
  readonly role: "user" | "assistant" | "tool";
  readonly content: string;
  readonly toolCallId?: string;
}
export interface MissionModel {
  next(input: { mission: MissionDefinition; history: readonly MissionMessage[]; redirect?: string; signal: AbortSignal }): Promise<MissionModelTurn>;
}
export interface MissionToolExecutor {
  execute(call: MissionToolCall, signal: AbortSignal, history?: readonly MissionMessage[], waitIfPaused?: () => Promise<void>): Promise<string>;
}
export interface MissionVerifier {
  verify(input: { mission: MissionDefinition; summary: string; history: readonly MissionMessage[]; signal: AbortSignal }): Promise<readonly RunEvidence[]>;
}
export interface MissionExecutionOptions {
  readonly journal: RunEventJournal;
  /** Optional shared coordinator lets multiple model-bound loops share one durable run registry. */
  readonly coordinator?: DurableRunCoordinator;
  readonly model: MissionModel;
  readonly tools: MissionToolExecutor;
  readonly verifier: MissionVerifier;
  readonly createId?: () => string;
  readonly maxTurns?: number;
  readonly maxToolCalls?: number;
  readonly maxMessageChars?: number;
}
export interface MissionExecutionHandle {
  readonly runId: string;
  readonly completion: Promise<RunSnapshot>;
}
interface ActiveMission {
  readonly mission: MissionDefinition;
  readonly controller: AbortController;
  readonly history: MissionMessage[];
  completion: Promise<RunSnapshot>;
  paused: boolean;
  pauseGate?: Promise<void>;
  readonly resumeWaiters: Set<() => void>;
  redirect?: string;
  userInput?: string;
  toolCalls: number;
  readonly seenToolCallIds: Set<string>;
}
function text(value: unknown, max: number, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} must be a non-empty string.`);
  if (value.length > max) throw new Error(`${label} exceeds the ${max}-character limit.`);
  return value;
}
function assertActive(signal: AbortSignal): void {
  if (signal.aborted) { const error = new Error("Mission execution was cancelled."); error.name = "AbortError"; throw error; }
}

/** Bounded model/tool/verification loop. Every tool call is delegated to the permission-enforcing executor. */
export class MissionAgentLoop {
  private readonly coordinator: DurableRunCoordinator;
  private readonly ownsCoordinator: boolean;
  private readonly journal: RunEventJournal;
  private readonly model: MissionModel;
  private readonly tools: MissionToolExecutor;
  private readonly verifier: MissionVerifier;
  private readonly createId: () => string;
  private readonly maxTurns: number;
  private readonly maxToolCalls: number;
  private readonly maxMessageChars: number;
  private readonly active = new Map<string, ActiveMission>();

  constructor(options: MissionExecutionOptions) {
    this.journal = options.journal;
    this.coordinator = options.coordinator ?? createDurableRunCoordinator(options.journal);
    this.ownsCoordinator = options.coordinator === undefined;
    this.model = options.model;
    this.tools = options.tools;
    this.verifier = options.verifier;
    this.createId = options.createId ?? (() => globalThis.crypto.randomUUID());
    this.maxTurns = options.maxTurns ?? 20;
    this.maxToolCalls = options.maxToolCalls ?? 40;
    this.maxMessageChars = options.maxMessageChars ?? 32_000;
    if (!Number.isSafeInteger(this.maxTurns) || this.maxTurns < 1 || this.maxTurns > 100) throw new Error("maxTurns must be from 1 to 100.");
    if (!Number.isSafeInteger(this.maxToolCalls) || this.maxToolCalls < 1 || this.maxToolCalls > 200) throw new Error("maxToolCalls must be from 1 to 200.");
    if (!Number.isSafeInteger(this.maxMessageChars) || this.maxMessageChars < 256 || this.maxMessageChars > 100_000) throw new Error("maxMessageChars must be from 256 to 100000.");
  }

  list(): readonly RunSnapshot[] { return this.coordinator.list(); }
  get(runId: string): RunSnapshot | undefined { return this.coordinator.get(runId); }

  /** Tool intents without a durable result are uncertain side effects; callers must reconcile them, never replay them. */
  listUnresolvedToolDispatches(): readonly { runId: string; callId: string; tool: string }[] {
    const pending = new Map<string, { runId: string; callId: string; tool: string }>();
    for (const event of this.journal.snapshot()) {
      const payload = event.payload as { runId?: unknown; callId?: unknown; tool?: unknown } | null;
      if (!payload || typeof payload.runId !== "string" || typeof payload.callId !== "string") continue;
      const key = `${payload.runId}:${payload.callId}`;
      if (event.type === "mission.tool-dispatch-started" && typeof payload.tool === "string") {
        pending.set(key, { runId: payload.runId, callId: payload.callId, tool: payload.tool });
      } else if (event.type === "mission.tool-result" || event.type === "mission.tool-dispatch-reconciled") {
        pending.delete(key);
      }
    }
    return Object.freeze([...pending.values()]);
  }

  async start(mission: MissionDefinition): Promise<MissionExecutionHandle> {
    const normalized = Object.freeze({
      id: text(mission.id, 128, "Mission ID"),
      title: text(mission.title, 240, "Mission title"),
      objective: text(mission.objective, 8_000, "Mission objective"),
      ...(mission.configRevision === undefined ? {} : { configRevision: mission.configRevision }),
    });
    const runId = this.createId();
    if (typeof runId !== "string" || !runId.trim() || this.active.has(runId) || this.coordinator.get(runId)) {
      throw new Error("Mission run ID generator must return a unique non-empty ID.");
    }
    await this.coordinator.create(runId, { configRevision: mission.configRevision ?? 0 });
    await this.append("mission.created", { runId, mission: normalized });
    await this.append("mission.message", { runId, message: { role: "user", content: normalized.objective } });
    const active: ActiveMission = {
      mission: normalized, controller: new AbortController(),
      history: [{ role: "user", content: normalized.objective }],
      paused: false, resumeWaiters: new Set(), toolCalls: 0, seenToolCallIds: new Set(), completion: Promise.resolve(this.coordinator.get(runId)!),
    };
    this.active.set(runId, active);
    active.completion = this.execute(runId, active);
    return Object.freeze({ runId, completion: active.completion });
  }

  /**
   * Reattach to a paused durable run after restart. The caller must supply a
   * freshly resolved model/tool adapter; uncertain side effects are rejected
   * until the user reconciles them.
   */
  async resumeExisting(runId: string): Promise<MissionExecutionHandle> {
    const current = this.coordinator.get(runId);
    if (!current || current.status !== "paused") {
      throw new Error("Only a paused durable mission can be resumed after restart.");
    }
    if (this.active.has(runId)) throw new Error("This mission is already active in this process.");
    const recovered = recoverMissionExecution(this.journal.snapshot(), runId);
    const history = [...recovered.history];
    for (const item of recovered.reconciliations) {
      const content = item.outcome === "applied"
        ? `Recovery note: interrupted ${item.tool} operation ${item.callId} was confirmed applied. Inspect the current workspace; do not repeat it blindly.`
        : `Recovery note: interrupted ${item.tool} operation ${item.callId} was confirmed not applied. Inspect the current workspace before deciding whether to retry.`;
      history.push({ role: "user", content });
      await this.append("mission.message", { runId, message: { role: "user", content } });
    }
    await this.append("mission.resumed-after-restart", {
      runId, recoveredMessages: history.length, reconciledDispatches: recovered.reconciliations.length,
    });
    const active: ActiveMission = {
      mission: recovered.mission, controller: new AbortController(), history,
      paused: false, resumeWaiters: new Set(), toolCalls: recovered.toolCalls,
      seenToolCallIds: new Set(recovered.seenToolCallIds),
      completion: Promise.resolve(current),
    };
    this.active.set(runId, active);
    active.completion = this.execute(runId, active, true, recovered.modelTurns);
    return Object.freeze({ runId, completion: active.completion });
  }

  async pause(runId: string): Promise<void> {
    const active = this.requireActive(runId);
    const current = this.coordinator.get(runId);
    if (!current || (current.status !== "running" && current.status !== "waiting")) {
      throw new Error("Only a running or waiting mission can be paused.");
    }
    active.paused = true;
    await this.append("mission.pause-requested", { runId, previousStatus: current.status });
    if (current.status === "waiting") await this.coordinator.transition(runId, "paused");
  }

  async resume(runId: string, input?: string): Promise<void> {
    const active = this.requireActive(runId);
    if (input !== undefined) active.userInput = text(input, this.maxMessageChars, "Mission input");
    await this.append("mission.resumed", { runId, hasInput: input !== undefined });
    active.paused = false;
    for (const wake of active.resumeWaiters) wake();
    active.resumeWaiters.clear();
  }

  /** Complete a verified mission only after an explicit user review action. */
  async review(runId: string, summary = "User reviewed the verified mission result."): Promise<RunSnapshot> {
    const current = this.coordinator.get(runId);
    if (!current || current.status !== "verifying") {
      throw new Error("Only a mission awaiting review can be marked complete.");
    }
    const at = new Date().toISOString();
    const evidence: RunEvidence = {
      id: this.createId(),
      kind: "review",
      summary: text(summary, 2_000, "Review summary"),
      recordedAt: at,
    };
    const completed = await this.coordinator.transition(runId, "completed", { at, evidence: [evidence] });
    await this.append("mission.user-reviewed", { runId, evidence });
    return completed;
  }

  async redirect(runId: string, instruction: string): Promise<void> {
    const active = this.requireActive(runId);
    active.redirect = text(instruction, 4_000, "Redirect instruction");
    await this.append("mission.redirected", { runId, instruction: active.redirect });
  }

  async cancel(runId: string, reason = "Cancelled by user."): Promise<RunSnapshot> {
    const active = this.requireActive(runId);
    active.controller.abort(reason);
    active.paused = false;
    for (const wake of active.resumeWaiters) wake();
    active.resumeWaiters.clear();
    return active.completion;
  }

  async close(): Promise<void> {
    for (const active of this.active.values()) {
      active.controller.abort("Mission loop is shutting down.");
      active.paused = false;
      for (const wake of active.resumeWaiters) wake();
      active.resumeWaiters.clear();
    }
    await Promise.allSettled([...this.active.values()].map(item => item.completion));
    if (this.ownsCoordinator) await this.coordinator.close();
  }

  private async execute(runId: string, active: ActiveMission, resumed = false, turnOffset = 0): Promise<RunSnapshot> {
    try {
      if (resumed) await this.coordinator.transition(runId, "running");
      else {
        await this.coordinator.transition(runId, "planned");
        await this.coordinator.transition(runId, "running");
      }
      for (let turn = turnOffset; turn < this.maxTurns; turn++) {
        await this.checkpoint(runId, active);
        assertActive(active.controller.signal);
        const redirect = active.redirect; active.redirect = undefined;
        const userInput = active.userInput; active.userInput = undefined;
        if (redirect) {
          const content = `Developer redirect: ${redirect}`;
          active.history.push({ role: "user", content });
          await this.append("mission.message", { runId, message: { role: "user", content } });
        }
        if (userInput) {
          active.history.push({ role: "user", content: userInput });
          await this.append("mission.message", { runId, message: { role: "user", content: userInput } });
        }
        const response = await this.model.next({
          mission: active.mission, history: Object.freeze([...active.history]),
          ...(redirect ? { redirect } : {}), signal: active.controller.signal,
        });
        await this.checkpoint(runId, active);
        assertActive(active.controller.signal);
        await this.append("mission.model-turn", { runId, turn: turn + 1, kind: response.kind });

        if (response.kind === "needs_input") {
          const question = text(response.question, this.maxMessageChars, "Model question");
          active.history.push({ role: "assistant", content: question });
          await this.append("mission.message", { runId, message: { role: "assistant", content: question } });
          await this.coordinator.transition(runId, "waiting");
          await this.append("mission.waiting-for-input", { runId, question });
          active.paused = true;
          await this.waitForResume(active);
          assertActive(active.controller.signal);
          await this.coordinator.transition(runId, "running");
          continue;
        }
        if (response.kind === "final") {
          const summary = text(response.summary, this.maxMessageChars, "Mission summary");
          active.history.push({ role: "assistant", content: summary });
          await this.append("mission.message", { runId, message: { role: "assistant", content: summary } });
          const evidence = await this.verifier.verify({
            mission: active.mission, summary, history: Object.freeze([...active.history]),
            signal: active.controller.signal,
          });
          assertActive(active.controller.signal);
          if (!Array.isArray(evidence) || evidence.length === 0) throw new Error("Independent verification produced no evidence.");
          const verifying = await this.coordinator.transition(runId, "verifying", { evidence });
          await this.append("mission.awaiting-review", { runId, summary, evidence });
          return verifying;
        }
        if (response.kind !== "tool_calls" || !Array.isArray(response.calls) || response.calls.length === 0) {
          throw new Error("The model returned an invalid mission turn.");
        }
        if (response.calls.length + active.toolCalls > this.maxToolCalls) throw new Error(`Mission exceeded the ${this.maxToolCalls}-tool-call limit.`);
        const toolCallSummary = JSON.stringify(response.calls);
        active.history.push({ role: "assistant", content: toolCallSummary });
        await this.append("mission.message", { runId, message: { role: "assistant", content: toolCallSummary } });
        for (const call of response.calls) {
          await this.checkpoint(runId, active);
          assertActive(active.controller.signal);
          const id = text(call.id, 128, "Tool call ID");
          if (active.seenToolCallIds.has(id)) throw new Error("Mission tool call IDs must be unique.");
          active.seenToolCallIds.add(id);
          const name = text(call.name, 128, "Tool name");
          // Record intent before dispatch. If the process dies before mission.tool-result,
          // recovery must treat this operation as uncertain and must never replay it blindly.
          await this.append("mission.tool-dispatch-started", { runId, callId: id, tool: name });
          let output: string;
          try {
            output = await this.tools.execute({ ...call, id, name }, active.controller.signal, Object.freeze([...active.history]), () => this.checkpoint(runId, active));
          } catch (error) {
            const message = error instanceof Error ? error.message : "Tool execution failed before a result was returned.";
            await this.append("mission.tool-result", { runId, callId: id, tool: name, error: message });
            await this.append("mission.message", {
              runId, message: { role: "tool", toolCallId: id, content: "Tool failed: " + message },
            });
            throw error;
          }
          if (typeof output !== "string" || output.length > this.maxMessageChars) throw new Error("Tool output must be a string within the configured message limit.");
          assertActive(active.controller.signal);
          active.toolCalls++;
          active.history.push({ role: "tool", toolCallId: id, content: output });
          await this.append("mission.tool-result", { runId, callId: id, tool: name, output });
          await this.append("mission.message", { runId, message: { role: "tool", toolCallId: id, content: output } });
        }
      }
      throw new Error(`Mission exceeded the ${this.maxTurns}-turn limit.`);
    } catch (error) {
      const current = this.coordinator.get(runId);
      if (current && !["completed", "failed", "cancelled"].includes(current.status)) {
        if (active.controller.signal.aborted) return this.coordinator.transition(runId, "cancelled");
        await this.append("mission.failed", { runId, error: error instanceof Error ? error.message : "Unknown mission failure" });
        return this.coordinator.transition(runId, "failed");
      }
      throw error;
    } finally {
      this.active.delete(runId);
    }
  }

  private async checkpoint(runId: string, active: ActiveMission): Promise<void> {
    assertActive(active.controller.signal);
    if (!active.paused) return;
    if (!active.pauseGate) {
      active.pauseGate = (async () => {
        if (this.coordinator.get(runId)?.status === "running") await this.coordinator.transition(runId, "paused");
        await this.waitForResume(active);
        assertActive(active.controller.signal);
        if (this.coordinator.get(runId)?.status === "paused") await this.coordinator.transition(runId, "running");
      })().finally(() => { active.pauseGate = undefined; });
    }
    await active.pauseGate;
  }

  private waitForResume(active: ActiveMission): Promise<void> {
    if (!active.paused) return Promise.resolve();
    return new Promise(resolve => { active.resumeWaiters.add(resolve); });
  }
  private requireActive(runId: string): ActiveMission {
    const active = this.active.get(runId);
    if (!active) throw new Error(`Mission is not active: ${runId}.`);
    return active;
  }
  private append(type: string, payload: unknown): Promise<unknown> { return this.journal.append(type, payload); }
}
