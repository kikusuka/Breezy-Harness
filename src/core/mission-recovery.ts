import { readMissionTranscript, type MissionTranscriptRecord } from "./mission-transcript";
import type { MissionDefinition, MissionMessage } from "./mission-agent-loop";

export interface RecoveredMissionExecution {
  readonly mission: MissionDefinition;
  readonly history: readonly MissionMessage[];
  readonly toolCalls: number;
  readonly seenToolCallIds: readonly string[];
  readonly modelTurns: number;
  readonly reconciliations: readonly {
    readonly callId: string;
    readonly outcome: "applied" | "not_applied";
    readonly tool: string;
  }[];
}

/**
 * Reconstructs a paused mission's safe continuation point. It refuses to
 * resume while a side-effecting dispatch has an unknown outcome.
 */
export function recoverMissionExecution(
  records: readonly MissionTranscriptRecord[],
  runId: string,
): RecoveredMissionExecution {
  if (!runId.trim()) throw new Error("A mission run ID is required.");
  let mission: MissionDefinition | undefined;
  for (const record of records) {
    if (record.type !== "mission.created" || !record.payload || typeof record.payload !== "object") continue;
    const payload = record.payload as { runId?: unknown; mission?: unknown };
    if (payload.runId !== runId || !payload.mission || typeof payload.mission !== "object") continue;
    const value = payload.mission as Record<string, unknown>;
    if (typeof value.id !== "string" || typeof value.title !== "string" || typeof value.objective !== "string") {
      throw new Error("The persisted mission definition is invalid.");
    }
    mission = {
      id: value.id, title: value.title, objective: value.objective,
      ...(Number.isSafeInteger(value.configRevision) ? { configRevision: value.configRevision as number } : {}),
    };
    break;
  }
  if (!mission) throw new Error(`No persisted mission definition exists for run: ${runId}.`);

  const dispatches = new Map<string, string>();
  const unresolved = new Set<string>();
  const reconciliations: Array<{ callId: string; outcome: "applied" | "not_applied"; tool: string }> = [];
  let modelTurns = 0;
  for (const record of records) {
    if (!record.payload || typeof record.payload !== "object") continue;
    const payload = record.payload as Record<string, unknown>;
    if (payload.runId !== runId) continue;
    if (record.type === "mission.model-turn") modelTurns = Math.max(modelTurns, Number.isSafeInteger(payload.turn) ? payload.turn as number : 0);
    if (record.type === "mission.tool-dispatch-started"
      && typeof payload.callId === "string" && typeof payload.tool === "string") {
      dispatches.set(payload.callId, payload.tool);
      unresolved.add(payload.callId);
    } else if (record.type === "mission.tool-result" && typeof payload.callId === "string") {
      unresolved.delete(payload.callId);
    } else if (record.type === "mission.tool-dispatch-reconciled"
      && typeof payload.callId === "string"
      && (payload.outcome === "applied" || payload.outcome === "not_applied")) {
      unresolved.delete(payload.callId);
      const tool = dispatches.get(payload.callId);
      if (tool) reconciliations.push({ callId: payload.callId, outcome: payload.outcome, tool });
    }
  }
  if (unresolved.size) {
    throw new Error("This mission has tool operations with unknown outcomes. Reconcile every interrupted operation before resuming.");
  }
  const history = readMissionTranscript(records, runId) as readonly MissionMessage[];
  if (!history.length || history[0].role !== "user" || history[0].content !== mission.objective) {
    throw new Error("The persisted mission transcript does not match its original objective.");
  }
  return Object.freeze({
    mission: Object.freeze(mission),
    history,
    toolCalls: dispatches.size,
    seenToolCallIds: Object.freeze([...dispatches.keys()]),
    modelTurns,
    reconciliations: Object.freeze(reconciliations.map(item => Object.freeze(item))),
  });
}
