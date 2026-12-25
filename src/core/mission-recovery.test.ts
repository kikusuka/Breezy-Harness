import { describe, expect, it } from "vitest";
import { recoverMissionExecution } from "./mission-recovery";

const record = (sequence: number, type: string, payload: unknown) => ({ sequence, type, payload });

describe("recoverMissionExecution", () => {
  it("restores the mission, transcript, counters, and reconciled operation notes", () => {
    const recovered = recoverMissionExecution([
      record(1, "mission.created", { runId: "run-1", mission: { id: "mission-1", title: "Fix tests", objective: "Inspect tests." } }),
      record(2, "mission.message", { runId: "run-1", message: { role: "user", content: "Inspect tests." } }),
      record(3, "mission.model-turn", { runId: "run-1", turn: 1, kind: "tool_calls" }),
      record(4, "mission.message", { runId: "run-1", message: { role: "assistant", content: "[]" } }),
      record(5, "mission.tool-dispatch-started", { runId: "run-1", callId: "call-1", tool: "breezy_read_file" }),
      record(6, "mission.tool-result", { runId: "run-1", callId: "call-1", tool: "breezy_read_file", output: "file contents" }),
      record(7, "mission.model-turn", { runId: "run-1", turn: 2, kind: "tool_calls" }),
      record(8, "mission.tool-dispatch-started", { runId: "run-1", callId: "call-2", tool: "breezy_write_file" }),
      record(9, "mission.tool-dispatch-reconciled", { runId: "run-1", callId: "call-2", outcome: "applied" }),
    ], "run-1");

    expect(recovered.mission).toEqual({ id: "mission-1", title: "Fix tests", objective: "Inspect tests." });
    expect(recovered.history).toEqual([
      { role: "user", content: "Inspect tests." },
      { role: "assistant", content: "[]" },
      { role: "tool", toolCallId: "call-1", content: "file contents" },
    ]);
    expect(recovered.toolCalls).toBe(2);
    expect(recovered.seenToolCallIds).toEqual(["call-1", "call-2"]);
    expect(recovered.modelTurns).toBe(2);
    expect(recovered.reconciliations).toEqual([
      { callId: "call-2", outcome: "applied", tool: "breezy_write_file" },
    ]);
  });

  it("refuses to resume while a side-effecting dispatch is unresolved", () => {
    expect(() => recoverMissionExecution([
      record(1, "mission.created", { runId: "run-2", mission: { id: "m", title: "Write", objective: "Write a file." } }),
      record(2, "mission.message", { runId: "run-2", message: { role: "user", content: "Write a file." } }),
      record(3, "mission.tool-dispatch-started", { runId: "run-2", callId: "call-1", tool: "breezy_write_file" }),
    ], "run-2")).toThrow(/reconcile every interrupted operation/i);
  });

  it("rejects a transcript that does not match the original objective", () => {
    expect(() => recoverMissionExecution([
      record(1, "mission.created", { runId: "run-3", mission: { id: "m", title: "Inspect", objective: "Original objective." } }),
      record(2, "mission.message", { runId: "run-3", message: { role: "user", content: "Different objective." } }),
    ], "run-3")).toThrow(/does not match its original objective/i);
  });

  it("does not mix records from another run", () => {
    expect(() => recoverMissionExecution([
      record(1, "mission.created", { runId: "other", mission: { id: "m", title: "Other", objective: "Other objective." } }),
    ], "run-4")).toThrow(/No persisted mission definition/);
  });
});
