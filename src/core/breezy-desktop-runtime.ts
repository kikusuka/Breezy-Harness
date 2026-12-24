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
import { deriveModelAdaptation, type AdaptationInput, type ModelAdaptation } from "./model-adaptation";
import { createPermissionEnforcedRunnerGateway, type RunnerRequest } from "./runner-gateway";
import { createRunnerProcessTransport } from "./runner-process-transport";

export async function createBreezyDesktopRuntime(workspacePath: string, runnerEntry: string) {
  if (typeof workspacePath !== "string" || !path.isAbsolute(workspacePath)) {
    throw new Error("A trusted absolute workspace root is required.");
  }
  const root = await realpath(workspacePath);
  if (!(await lstat(root)).isDirectory()) throw new Error("Workspace root must be a directory.");
  const projectId = createHash("sha256").update(root).digest("hex");
  const auditRoot = path.join(os.homedir(), ".breezy-harness", "projects", projectId);
  const journal = await createEventJournal(auditRoot);
  // One-time approvals are never restored as grants after a crash or restart.
  try {
    await denyUnresolvedApprovalsOnStartup(journal);
  } catch (error) {
    await journal.close().catch(() => undefined);
    throw error;
  }
  const modelPerformance = createModelPerformanceTracker(journal);
  const runCoordinator = createDurableRunCoordinator(journal);
  // A process restart must not leave an old run falsely marked as actively running.
  for (const run of runCoordinator.list()) {
    if (run.status === "running") await runCoordinator.transition(run.id, "paused");
  }
  const env: Record<string, string> = {};
  for (const key of ["PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR"]) {
    const value = process.env[key];
    if (typeof value === "string" && value.length > 0) env[key] = value;
  }
  if (process.versions["electron"]) env.ELECTRON_RUN_AS_NODE = "1";
  const host = new RunnerProcessHost({ workspaceRoot: root, runnerEntry, timeoutMs: 15000, env: Object.freeze(env) });
  const pendingApprovals = new Map<string, { request: { id: string; capability: string; resource: string; projectId: string }; resolve: (approved: boolean) => void; expiresAt: string; timer: ReturnType<typeof setTimeout> }>();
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
      const expiresAt = new Date(Date.now() + 120_000).toISOString();
      // Do not expose an approval to the UI until its pending state is durable.
      await journal.append("permission.approval-pending", {
        requestId: request.id, capability: request.capability, resource: request.resource, projectId: request.projectId, expiresAt,
      });
      return new Promise<boolean>(resolve => {
        const timer = setTimeout(() => {
          const pending = pendingApprovals.get(request.id);
          if (!pending) return;
          pendingApprovals.delete(request.id);
          void journal.append("permission.approval-resolved", {
            requestId: request.id, approved: false, reason: "Approval timed out; denied by default.",
          }).catch(() => undefined).finally(() => resolve(false));
        }, 120_000);
        pendingApprovals.set(request.id, {
          request: { id: request.id, capability: request.capability, resource: request.resource, projectId: request.projectId ?? projectId },
          resolve, expiresAt, timer,
        });
      });
    },
  });

  return Object.freeze({
    async execute(input: { method: RunnerRequest["method"]; path?: string; content?: string; command?: string; args?: string[] }) {
      const id = randomUUID();
      return gateway.execute({
          version: 1, id, method: input.method,
          ...(input.path !== undefined ? { path: input.path } : {}),
          ...(input.content !== undefined ? { content: input.content } : {}),
          ...(input.command !== undefined ? { command: input.command } : {}),
          ...(input.args !== undefined ? { args: input.args } : {}),
      });
    },
    listPendingApprovals() {
      return [...pendingApprovals.values()].map(({ request, expiresAt }) => ({ ...request, expiresAt }));
    },
    async resolveApproval(id: string, approved: boolean) {
      if (typeof id !== "string" || !id.trim() || typeof approved !== "boolean") throw new Error("Approval resolution requires an ID and an explicit decision.");
      const pending = pendingApprovals.get(id);
      if (!pending) throw new Error("This approval is no longer pending or has expired.");
      clearTimeout(pending.timer);
      pendingApprovals.delete(id);
      try {
        await journal.append("permission.approval-resolved", { requestId: id, approved, reason: approved ? "User approved once." : "User denied." });
      } catch {
        pending.resolve(false);
        throw new Error("Approval decision could not be durably recorded; operation was denied.");
      }
      pending.resolve(approved);
      return { id, status: approved ? "approved" : "denied" };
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
    completeMissionReview(id: string, review: { id: string; kind: "review"; summary: string; recordedAt: string }) {
      const current = runCoordinator.get(id);
      if (!current || current.status !== "verifying") {
        throw new Error("Only a mission awaiting review can be completed.");
      }
      if (!review || review.kind !== "review" || typeof review.id !== "string" || !review.id.trim()
        || typeof review.summary !== "string" || !review.summary.trim()
        || typeof review.recordedAt !== "string" || Number.isNaN(Date.parse(review.recordedAt))) {
        throw new Error("Mission completion requires a valid explicit user review record.");
      }
      return runCoordinator.transition(id, "completed", { at: review.recordedAt, evidence: [review] });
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
        await host.stop();
      } finally {
        await runCoordinator.close();
      }
    },
  });
}
