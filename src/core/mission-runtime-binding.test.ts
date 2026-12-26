import { describe, expect, it } from "vitest";
import { readMissionRuntimeBinding } from "./mission-runtime-binding";

describe("readMissionRuntimeBinding", () => {
  it("restores the latest exact binding for the requested run", () => {
    expect(readMissionRuntimeBinding([
      { type: "mission.runtime-binding", payload: { runId: "other", modelId: "wrong", sessionId: "other-session" } },
      { type: "mission.runtime-binding", payload: { runId: "run-1", modelId: "provider/model", sessionId: "session-1" } },
      { type: "mission.runtime-binding", payload: { runId: "run-1", modelId: "provider/model-v2", sessionId: "session-1" } },
    ], "run-1")).toEqual({
      runId: "run-1", modelId: "provider/model-v2", sessionId: "session-1",
      agentsPerProject: "single", agentContext: "isolated", executionMode: "sequential",
    });
  });


  it("restores saved team settings and keeps legacy records safe", () => {
    expect(readMissionRuntimeBinding([
      { type: "mission.runtime-binding", payload: {
        runId: "run-team", modelId: "provider/model", sessionId: "session-team",
        agentsPerProject: "multiple", agentContext: "shared", executionMode: "parallel",
      } },
    ], "run-team")).toMatchObject({
      agentsPerProject: "multiple", agentContext: "shared", executionMode: "parallel",
    });
  });

  it("fails closed when no binding exists", () => {
    expect(() => readMissionRuntimeBinding([], "run-1")).toThrow(/no persisted model\/session binding/i);
  });

  it("rejects malformed bindings rather than substituting defaults", () => {
    expect(() => readMissionRuntimeBinding([
      { type: "mission.runtime-binding", payload: { runId: "run-1", modelId: " ", sessionId: "session-1" } },
    ], "run-1")).toThrow(/binding is invalid/i);
  });
});
