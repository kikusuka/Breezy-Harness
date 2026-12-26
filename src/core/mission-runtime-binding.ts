export interface MissionRuntimeBinding {
  readonly runId: string;
  readonly modelId: string;
  readonly sessionId: string;
  readonly agentsPerProject: "single" | "multiple";
  readonly agentContext: "isolated" | "shared";
  readonly executionMode: "sequential" | "parallel";
}

export interface MissionRuntimeBindingRecord {
  readonly type: string;
  readonly payload: unknown;
}

/** Returns the most recently persisted exact model/session binding for a run. */
export function readMissionRuntimeBinding(
  records: readonly MissionRuntimeBindingRecord[],
  runId: string,
): MissionRuntimeBinding {
  if (typeof runId !== "string" || !runId.trim()) throw new Error("A mission run ID is required.");
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index];
    if (record.type !== "mission.runtime-binding" || !record.payload || typeof record.payload !== "object") continue;
    const payload = record.payload as Record<string, unknown>;
    if (payload.runId !== runId) continue;
    if (typeof payload.modelId !== "string" || !payload.modelId.trim()
      || typeof payload.sessionId !== "string" || !payload.sessionId.trim()) {
      throw new Error("The persisted model/session binding is invalid.");
    }
    const agentsPerProject = payload.agentsPerProject === "multiple" ? "multiple" : "single";
    const agentContext = payload.agentContext === "shared" ? "shared" : "isolated";
    const executionMode = payload.executionMode === "parallel" ? "parallel" : "sequential";
    return Object.freeze({ runId, modelId: payload.modelId, sessionId: payload.sessionId, agentsPerProject, agentContext, executionMode });
  }
  throw new Error("This mission has no persisted model/session binding and cannot be safely resumed after restart.");
}
