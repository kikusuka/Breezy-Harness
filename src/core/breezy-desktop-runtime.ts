import { createHash, randomUUID } from "node:crypto";
import { lstat, realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { RunnerProcessHost } from "../../experiments/runner-prototype/runner-process-host.mjs";
import { createEventJournal } from "../../packages/journal/src/event-journal.js";
import { createDurableRunCoordinator } from "./durable-run-coordinator";
import type { RunStatus, TransitionOptions } from "./run-lifecycle";
import { createModelPerformanceTracker, type ModelOutcomeRecord } from "./model-performance-tracker";
import { denyUnresolvedApprovalsOnStartup } from "./approval-recovery";
import { readMissionTranscript } from "./mission-transcript";
import { readMissionRuntimeBinding } from "./mission-runtime-binding";
import { deriveModelAdaptation, type AdaptationInput, type ModelAdaptation } from "./model-adaptation";
import { createPermissionEnforcedRunnerGateway, type RunnerRequest } from "./runner-gateway";
import { createRunnerProcessTransport } from "./runner-process-transport";
import { MissionAgentLoop } from "./mission-agent-loop";
import { runMissionTeam } from "./mission-team";
import { createTheiaMissionModelAdapter, type TheiaLanguageModel, type TheiaCancellationSource } from "./theia-mission-model-adapter";

export async function createBreezyDesktopRuntime(workspacePath: string, runnerEntry: string) {
  if (typeof workspacePath !== "string" || !path.isAbsolute(workspacePath)) {
    throw new Error("A trusted absolute workspace root is required.");
  }
  const root = await realpath(workspacePath);
  if (!(await lstat(root)).isDirectory()) throw new Error("Workspace root must be a directory.");
  const projectId = createHash("sha256").update(root).digest("hex");
  const auditRoot = path.join(os.homedir(), ".breezy-harness", "projects", projectId);
  const journal = await createEventJournal(auditRoot);
  await denyUnresolvedApprovalsOnStartup(journal);
  const modelPerformance = createModelPerformanceTracker(journal);
  const runCoordinator = createDurableRunCoordinator(journal);
  // A process restart must not leave an old run falsely marked as actively running.
  for (const run of runCoordinator.list()) {
    if (run.status === "running" || run.status === "waiting" || run.status === "replanning") {
      await runCoordinator.transition(run.id, "paused");
    }
  }
  const env: Record<string, string> = {};
  for (const key of ["PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR"]) {
    const value = process.env[key];
    if (typeof value === "string" && value.length > 0) env[key] = value;
  }
  if (process.versions["electron"]) env.ELECTRON_RUN_AS_NODE = "1";
  const host = new RunnerProcessHost({ workspaceRoot: root, runnerEntry, timeoutMs: 110000, env: Object.freeze(env) });
  const inFlight = new Set<Promise<unknown>>();
  const pendingApprovals = new Map<string, { request: { id: string; capability: string; resource: string }; resolve: (approved: boolean) => void; timer: ReturnType<typeof setTimeout> }>();
  const missionLoops = new Map<string, MissionAgentLoop>();
  const gateway = createPermissionEnforcedRunnerGateway({
    transport: createRunnerProcessTransport(host),
    journal,
    context: { projectId },
    getPolicies: () => [
      { id: "workspace-read", capability: "workspace.read", resource: "*", effect: "allow", scope: "project", projectId },
      { id: "workspace-write-approval", capability: "workspace.write", resource: "*", effect: "require-approval", scope: "project", projectId },
      { id: "process-execute-approval", capability: "process.execute", resource: "*", effect: "require-approval", scope: "project", projectId },
    ],
    requestApproval: async request => {
      return new Promise<boolean>(resolve => {
        const timer = setTimeout(() => {
          pendingApprovals.delete(request.id);
          resolve(false);
        }, 120_000);
        pendingApprovals.set(request.id, {
          request: { id: request.id, capability: request.capability, resource: request.resource },
          resolve, timer,
        });
      });
    },
  });

  return Object.freeze({
    async execute(input: { method: RunnerRequest["method"]; path?: string; content?: string; command?: string; args?: string[] }) {
      const id = randomUUID();
      const operation = gateway.execute({
        version: 1, id, method: input.method,
        ...(input.path !== undefined ? { path: input.path } : {}),
        ...(input.content !== undefined ? { content: input.content } : {}),
        ...(input.command !== undefined ? { command: input.command } : {}),
        ...(input.args !== undefined ? { args: input.args } : {}),
      });
      inFlight.add(operation);
      try {
        return await operation;
      } finally {
        inFlight.delete(operation);
      }
    },
    listPendingApprovals() {
      return [...pendingApprovals.values()].map(item => item.request);
    },
    resolveApproval(id: string, approved: boolean) {
      const pending = pendingApprovals.get(id);
      if (!pending) throw new Error("This approval request is no longer pending.");
      pendingApprovals.delete(id);
      clearTimeout(pending.timer);
      pending.resolve(approved === true);
      return { id, approved: approved === true };
    },
    async startMission(input: {
      runId: string; missionId: string; title: string; objective: string; modelId: string; sessionId: string; resumeExisting?: boolean;
      agentsPerProject?: "single" | "multiple"; agentContext?: "isolated" | "shared"; executionMode?: "sequential" | "parallel";
    }, model: TheiaLanguageModel, createCancellationSource: () => TheiaCancellationSource) {
      if (!input || !input.runId || !input.missionId || !input.title || !input.objective || !input.sessionId) {
        throw new Error("A mission ID, title, objective, run ID, and chat session are required.");
      }
      if (!model || model.id !== input.modelId || model.status?.status !== "ready") {
        throw new Error("The exact selected Theia model is unavailable or not ready. No fallback was used.");
      }
      const existingRun = runCoordinator.get(input.runId);
      if (input.resumeExisting === true) {
        if (missionLoops.has(input.runId)) {
          throw new Error("This mission is already attached to the current desktop process.");
        }
        if (!existingRun || existingRun.status !== "paused") {
          throw new Error("Only a paused mission can be resumed after a desktop restart.");
        }
        const saved = readMissionRuntimeBinding(journal.snapshot(), input.runId);
        if (saved.modelId !== input.modelId || saved.sessionId !== input.sessionId) {
          throw new Error("The original model and chat session must be restored exactly before this mission can continue.");
        }
        input = { ...input, agentsPerProject: saved.agentsPerProject, agentContext: saved.agentContext, executionMode: saved.executionMode };
      } else {
        if (existingRun) throw new Error("This mission run already exists.");
        input = {
          ...input,
          agentsPerProject: input.agentsPerProject === "multiple" ? "multiple" : "single",
          agentContext: input.agentContext === "shared" ? "shared" : "isolated",
          executionMode: input.executionMode === "parallel" ? "parallel" : "sequential",
        };
        await journal.append("mission.runtime-binding", {
          runId: input.runId, modelId: input.modelId, sessionId: input.sessionId,
          agentsPerProject: input.agentsPerProject, agentContext: input.agentContext, executionMode: input.executionMode,
          recordedAt: new Date().toISOString(),
        });
      }
      const agentsPerProject = input.agentsPerProject === "multiple" ? "multiple" : "single";
      const agentContext = input.agentContext === "shared" ? "shared" : "isolated";
      const executionMode = input.executionMode === "parallel" ? "parallel" : "sequential";
      const priorDelegatedTasks = new Set(journal.snapshot().filter(event => {
        if (event.type !== "mission.worker.started" || !event.payload || typeof event.payload !== "object") return false;
        const payload = event.payload as Record<string, unknown>;
        return payload.parentRunId === input.runId && typeof payload.delegationCallId === "string" && typeof payload.taskId === "string";
      }).map(event => {
        const payload = event.payload as Record<string, unknown>;
        return `${payload.delegationCallId}:${payload.taskId}`;
      }));
      let delegatedWorkerCount = priorDelegatedTasks.size;
      let mutationQueue: Promise<unknown> = Promise.resolve();
      const executeWorkspaceTool = async (call: { name: string; arguments: unknown }, signal: AbortSignal): Promise<string> => {
        if (signal.aborted) throw new Error("Mission tool call was cancelled.");
        const args = call.arguments && typeof call.arguments === "object" && !Array.isArray(call.arguments)
          ? call.arguments as Record<string, unknown> : {};
        const method: RunnerRequest["method"] | undefined = call.name === "breezy_list_files" ? "list"
          : call.name === "breezy_read_file" ? "read"
          : call.name === "breezy_write_file" ? "write"
          : call.name === "breezy_run_command" ? "run" : undefined;
        if (!method) throw new Error("Unsupported mission tool.");
        const operation = async () => {
          if (signal.aborted) throw new Error("Mission tool call was cancelled before Runner dispatch.");
          const request = {
            version: 1 as const, id: randomUUID(), method,
            ...(typeof args.path === "string" ? { path: args.path } : {}),
            ...(typeof args.content === "string" ? { content: args.content } : {}),
            ...(typeof args.command === "string" ? { command: args.command } : {}),
            ...(Array.isArray(args.args) && args.args.every(value => typeof value === "string") ? { args: args.args as string[] } : {}),
          };
          const cancelPendingApproval = () => {
            const pending = pendingApprovals.get(request.id);
            if (pending) {
              pendingApprovals.delete(request.id);
              clearTimeout(pending.timer);
              pending.resolve(false);
            }
          };
          signal.addEventListener("abort", cancelPendingApproval, { once: true });
          let response;
          try {
            response = await gateway.execute(request);
          } finally {
            signal.removeEventListener("abort", cancelPendingApproval);
          }
          if (!response.ok) throw new Error(response.error?.message ?? "Runner operation failed.");
          if (method === "write") {
            const readback = await gateway.execute({ version: 1, id: randomUUID(), method: "read", path: request.path });
            if (!readback.ok || (readback.result as { content?: unknown } | undefined)?.content !== args.content) {
              throw new Error("Write verification failed: the saved file did not match the requested content.");
            }
            return JSON.stringify({ method, result: response.result, readbackVerified: true });
          }
          if (method === "run") {
            const result = response.result as { exitCode?: unknown } | undefined;
            return JSON.stringify({ method, result, exitCodeVerified: result?.exitCode === 0 });
          }
          return JSON.stringify({ method, result: response.result, runtimeVerified: true });
        };
        if (method !== "write" && method !== "run") return operation();
        const queued = mutationQueue.then(operation, operation);
        mutationQueue = queued.then(() => undefined, () => undefined);
        return queued;
      };
      const verifyMission = async ({ history, signal }: { history: readonly { role: string; content: string }[]; signal: AbortSignal }) => {
        if (signal.aborted) throw new Error("Mission verification was cancelled.");
        const results = history.filter(message => message.role === "tool");
        const successful = results.filter(message => {
          try {
            const value = JSON.parse(message.content) as Record<string, unknown>;
            return value !== null && typeof value === "object"
              && (value.runtimeVerified === true || value.readbackVerified === true || value.exitCodeVerified === true);
          } catch { return false; }
        });
        const verifiedWorkers = results.reduce((count, message) => {
          try {
            const value = JSON.parse(message.content) as { workers?: unknown };
            if (!Array.isArray(value.workers)) return count;
            return count + value.workers.filter(worker => {
              if (!worker || typeof worker !== "object") return false;
              const evidence = (worker as { evidence?: unknown }).evidence;
              return Array.isArray(evidence) && evidence.some(item => item && typeof item === "object"
                && (item as { kind?: unknown }).kind === "runtime"
                && typeof (item as { summary?: unknown }).summary === "string");
            }).length;
          } catch { return count; }
        }, 0);
        if (successful.length === 0 && verifiedWorkers === 0) return [];
        return [{
          id: randomUUID(), kind: "runtime" as const,
          summary: `${successful.length} direct Runner operation(s) and ${verifiedWorkers} independently verified worker task(s) supplied runtime evidence; writes were read back and compared, and commands required exit code 0.`,
          recordedAt: new Date().toISOString(),
        }];
      };
      const adapter = createTheiaMissionModelAdapter({
        model, sessionId: input.sessionId, createCancellationSource,
        allowDelegation: agentsPerProject === "multiple",
      });
      const loop = new MissionAgentLoop({
        journal, coordinator: runCoordinator, model: adapter,
        createId: (() => { let first = true; return () => { if (first) { first = false; return input.runId; } return randomUUID(); }; })(),
        tools: {
          async execute(call, signal, history = [], waitIfPaused = async () => undefined) {
            if (call.name !== "breezy_delegate_tasks") return executeWorkspaceTool(call, signal);
            if (agentsPerProject !== "multiple") throw new Error("Multi-agent execution is disabled in workspace Settings.");
            const args = call.arguments && typeof call.arguments === "object" && !Array.isArray(call.arguments)
              ? call.arguments as Record<string, unknown> : {};
            if (!Array.isArray(args.tasks)) throw new Error("Delegation requires a tasks array.");
            if (args.tasks.length < 1 || args.tasks.length > 8 || delegatedWorkerCount + args.tasks.length > 8) {
              throw new Error("A mission may delegate at most eight worker tasks in total.");
            }
            delegatedWorkerCount += args.tasks.length;
            const sharedContext = [history.slice(-8).map(message => `${message.role.toUpperCase()}: ${message.content}`).join("\n").slice(-3_000)];
            const results = await runMissionTeam({
              tasks: args.tasks as { id: string; title: string; objective: string }[],
              contextMode: agentContext,
              executionMode,
              maxParallelWorkers: 3,
              sharedContext,
              signal,
              waitIfPaused,
              record: event => journal.append(event.type, { parentRunId: input.runId, delegationCallId: call.id, ...event }),
              async runWorker({ task, context, signal: workerSignal }) {
                const workerAdapter = createTheiaMissionModelAdapter({
                  model, sessionId: input.sessionId, createCancellationSource,
                  allowDelegation: false,
                  rolePrompt: "You are an independent delegated worker. Complete only the assigned task, use workspace tools for evidence, and return a concise verified result. Do not delegate or expand the task.",
                });
                const workerLoop = new MissionAgentLoop({
                  journal, coordinator: runCoordinator, model: workerAdapter,
                  tools: {
                    execute: async (workerCall, workerSignal) => {
                      await waitIfPaused();
                      return executeWorkspaceTool(workerCall, workerSignal);
                    },
                  },
                  verifier: { verify: verifyMission },
                  maxTurns: 12, maxToolCalls: 24,
                });
                try {
                  const objective = [
                    task.objective,
                    ...(context.length ? ["Shared lead context:", ...context] : []),
                  ].join("\n\n");
                  const handle = await workerLoop.start({
                    id: `worker-${randomUUID()}`,
                    title: task.title,
                    objective,
                  });
                  const cancelWorker = () => { void workerLoop.cancel(handle.runId).catch(() => undefined); };
                  workerSignal.addEventListener("abort", cancelWorker, { once: true });
                  if (workerSignal.aborted) cancelWorker();
                  try {
                    const snapshot = await handle.completion;
                    if (snapshot.status !== "verifying") {
                      throw new Error(`Worker ${task.id} ended in state ${snapshot.status}.`);
                    }
                    let summary: string | undefined;
                    for (const event of journal.snapshot()) {
                      if (event.type !== "mission.awaiting-review") continue;
                      const payload = event.payload && typeof event.payload === "object" ? event.payload as Record<string, unknown> : {};
                      if (payload.runId === handle.runId && typeof payload.summary === "string") summary = payload.summary;
                    }
                    const workerEvidence = snapshot.evidence.filter(item => item.kind === "runtime");
                    if (!summary || workerEvidence.length === 0) throw new Error(`Worker ${task.id} produced no verified summary and evidence.`);
                    return JSON.stringify({ runId: handle.runId, summary, evidence: workerEvidence });
                  } finally {
                    workerSignal.removeEventListener("abort", cancelWorker);
                  }
                } finally {
                  await workerLoop.close();
                }
              },
            });
            const workers = results.map(result => {
              const detail = JSON.parse(result.summary) as { runId: string; summary: string; evidence: unknown[] };
              return { taskId: result.taskId, workerRunId: detail.runId, summary: detail.summary, evidence: detail.evidence };
            });
            return JSON.stringify({ workers });
          },
        },
        verifier: { verify: verifyMission },
      });
      missionLoops.set(input.runId, loop);
      const handle = input.resumeExisting === true
        ? await loop.resumeExisting(input.runId)
        : await loop.start({ id: input.missionId, title: input.title, objective: input.objective });
      return { runId: handle.runId, status: runCoordinator.get(handle.runId)?.status ?? "running" };
    },
    getMissionDetails(runId: string) {
      let details: { summary?: string; question?: string; error?: string; evidence?: unknown[] } = {};
      for (const event of journal.snapshot()) {
        const payload = event.payload && typeof event.payload === "object" ? event.payload as Record<string, unknown> : {};
        if (payload.runId !== runId) continue;
        if (event.type === "mission.awaiting-review") {
          details = {
            ...details,
            ...(typeof payload.summary === "string" ? { summary: payload.summary } : {}),
            ...(Array.isArray(payload.evidence) ? { evidence: payload.evidence } : {}),
          };
        } else if (event.type === "mission.waiting-for-input" && typeof payload.question === "string") {
          details = { ...details, question: payload.question };
        } else if (event.type === "mission.failed" && typeof payload.error === "string") {
          details = { ...details, error: payload.error };
        }
      }
      return details;
    },
    listUnresolvedToolDispatches() {
      const pending = new Map<string, { runId: string; callId: string; tool: string }>();
      for (const event of journal.snapshot()) {
        const payload = event.payload && typeof event.payload === "object" ? event.payload as Record<string, unknown> : {};
        if (typeof payload.runId !== "string" || typeof payload.callId !== "string") continue;
        const key = payload.runId + ":" + payload.callId;
        if (event.type === "mission.tool-dispatch-started" && typeof payload.tool === "string") {
          pending.set(key, { runId: payload.runId, callId: payload.callId, tool: payload.tool });
        } else if (event.type === "mission.tool-result" || event.type === "mission.tool-dispatch-reconciled") pending.delete(key);
      }
      return [...pending.values()];
    },
    async reconcileToolDispatch(runId: string, callId: string, outcome: "applied" | "not_applied") {
      if (!runCoordinator.get(runId) || !callId.trim()) throw new Error("A valid interrupted mission and tool call are required.");
      const unresolved = this.listUnresolvedToolDispatches().some(item => item.runId === runId && item.callId === callId);
      if (!unresolved) throw new Error("This tool dispatch is no longer awaiting reconciliation.");
      await journal.append("mission.tool-dispatch-reconciled", {
        runId, callId, outcome,
        reconciledAt: new Date().toISOString(),
      });
      return { runId, callId, outcome };
    },
    async reviewMission(runId: string, summary?: string) {
      const current = runCoordinator.get(runId);
      if (!current || current.status !== "verifying") throw new Error("Only a verified mission awaiting review can be completed.");
      const at = new Date().toISOString();
      const evidence = { id: randomUUID(), kind: "review" as const, summary: summary?.trim() || "User reviewed the verified mission result.", recordedAt: at };
      const completed = await runCoordinator.transition(runId, "completed", { at, evidence: [evidence] });
      await journal.append("mission.user-reviewed", { runId, evidence }, at);
      const transcript = readMissionTranscript(journal.snapshot(), runId);
      const workerRunIds = new Set<string>();
      for (const message of transcript) {
        if (message.role !== "tool") continue;
        try {
          const value = JSON.parse(message.content) as { workers?: unknown };
          if (!Array.isArray(value.workers)) continue;
          for (const worker of value.workers) {
            if (worker && typeof worker === "object" && typeof (worker as { workerRunId?: unknown }).workerRunId === "string") {
              workerRunIds.add((worker as { workerRunId: string }).workerRunId);
            }
          }
        } catch { /* Non-delegation tool output is not a worker result. */ }
      }
      for (const workerRunId of workerRunIds) {
        const worker = runCoordinator.get(workerRunId);
        if (!worker || worker.status !== "verifying") continue;
        const workerReview = {
          id: randomUUID(), kind: "review" as const,
          summary: "The user reviewed the parent mission result, including this worker's contribution.",
          recordedAt: at,
        };
        try {
          await runCoordinator.transition(workerRunId, "completed", { at, evidence: [workerReview] });
          await journal.append("mission.worker.user-reviewed", { parentRunId: runId, workerRunId, evidence: workerReview }, at);
        } catch (error) {
          await journal.append("mission.worker.review-finalization-failed", {
            parentRunId: runId, workerRunId,
            error: error instanceof Error ? error.message : "Worker review finalization failed.",
          }, at);
        }
      }
      return completed;
    },
    async resumeMission(runId: string, input: string) {
      const loop = missionLoops.get(runId);
      if (!loop) throw new Error("This mission cannot be resumed after a desktop restart. Review its recovery state and start a new attempt only when safe.");
      await loop.resume(runId, input);
      return runCoordinator.get(runId);
    },
    async pauseMission(runId: string) {
      const loop = missionLoops.get(runId);
      if (!loop) throw new Error("This mission is not active in the current desktop process.");
      await loop.pause(runId);
      return runCoordinator.get(runId);
    },
    async cancelMission(runId: string) {
      const loop = missionLoops.get(runId);
      if (!loop) throw new Error("This mission is not active in the current desktop process. It was not replayed.");
      return loop.cancel(runId);
    },
    getModelAdaptation(input: Omit<AdaptationInput, "outcomes">): ModelAdaptation {
      return deriveModelAdaptation({
        ...input,
        outcomes: modelPerformance.getOutcomes(input.model.providerId, input.model.modelId, input.taskKind),
      });
    },
    /** Record calibration only after a completed run contains an explicit, durable review record. */
    recordMissionReviewOutcome(runId: string, outcome: ModelOutcomeRecord) {
      const run = runCoordinator.get(runId);
      const review = run?.evidence.find(item => item.kind === "review");
      if (!run || run.status !== "completed" || !review || review.recordedAt !== outcome.recordedAt
        || outcome.succeeded !== true || outcome.verified !== true) {
        throw new Error("Model calibration requires a completed mission with a matching explicit review record.");
      }
      return modelPerformance.record(outcome);
    },
    listModelPerformance() {
      return modelPerformance.listModels();
    },
    createMission(id: string, options?: { at?: string; configRevision?: number }) {
      return runCoordinator.create(id, options);
    },
    transitionMission(id: string, nextStatus: RunStatus, options?: TransitionOptions) {
      return runCoordinator.transition(id, nextStatus, options);
    },
    listMissions() {
      return runCoordinator.list();
    },
    listMissionTranscript(runId: string) {
      return readMissionTranscript(journal.snapshot(), runId);
    },
    listActivityEvents(limit = 100) {
      const boundedLimit = Number.isSafeInteger(limit) ? Math.max(1, Math.min(limit, 200)) : 100;
      return journal.snapshot().slice(-boundedLimit).reverse().map(record => {
        const payload = record.payload && typeof record.payload === "object" ? record.payload as Record<string, unknown> : {};
        let summary: Record<string, unknown> = {};
        if (record.type.startsWith("permission.")) {
          const request = payload.request && typeof payload.request === "object" ? payload.request as Record<string, unknown> : {};
          summary = {
            ...(typeof request.capability === "string" ? { capability: request.capability } : {}),
            ...(typeof request.resource === "string" ? { resource: request.resource } : {}),
            ...(typeof payload.status === "string" ? { status: payload.status } : {}),
            ...(typeof payload.reason === "string" ? { reason: payload.reason } : {}),
          };
        } else if (record.type === "run.created") {
          const snapshot = payload.snapshot && typeof payload.snapshot === "object" ? payload.snapshot as Record<string, unknown> : {};
          summary = { runId: snapshot.id, status: snapshot.status };
        } else if (record.type === "run.transitioned") {
          summary = { runId: payload.runId, status: payload.nextStatus };
        } else if (record.type.startsWith("mission.worker.")) {
          summary = {
            parentRunId: payload.parentRunId, taskId: payload.taskId, workerRunId: payload.workerRunId,
            summary: payload.summary, error: payload.error,
            status: record.type.slice("mission.worker.".length),
          };
        } else if (record.type === "model.outcome.recorded") {
          summary = {
            providerId: payload.providerId, modelId: payload.modelId, taskKind: payload.taskKind,
            succeeded: payload.succeeded, verified: payload.verified,
          };
        }
        return { sequence: record.sequence, at: record.at, type: record.type, payload: summary };
      });
    },
    async dispose() {
      try {
        await Promise.allSettled([...missionLoops.values()].map(loop => loop.close()));
        missionLoops.clear();
        for (const [id, pending] of pendingApprovals) {
          pendingApprovals.delete(id);
          clearTimeout(pending.timer);
          pending.resolve(false);
        }
        await Promise.allSettled([...inFlight]);
        await host.stop();
      } finally {
        await runCoordinator.close();
      }
    },
  });
}
