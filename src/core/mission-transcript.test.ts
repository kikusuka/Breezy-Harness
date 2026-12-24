import { describe, expect, it } from "vitest";
import { readMissionTranscript } from "./mission-transcript";

describe("readMissionTranscript", () => {
  it("reconstructs only the selected mission in journal order", () => {
    const result = readMissionTranscript([
      { sequence: 1, type: "mission.message", payload: { runId: "run-a", message: { role: "user", content: "Fix tests" } } },
      { sequence: 2, type: "mission.message", payload: { runId: "run-b", message: { role: "user", content: "Other task" } } },
      { sequence: 3, type: "mission.message", payload: { runId: "run-a", message: { role: "assistant", content: "I will inspect the tests." } } },
      { sequence: 4, type: "mission.tool-result", payload: { runId: "run-a", callId: "call-1", tool: "test", output: "2 tests failed" } },
      { sequence: 5, type: "mission.message", payload: { runId: "run-a", message: { role: "tool", toolCallId: "call-1", content: "2 tests failed" } } },
      { sequence: 6, type: "mission.tool-dispatch-started", payload: { runId: "run-a", callId: "call-2", tool: "test" } },
    ], "run-a");
    expect(result).toEqual([
      { role: "user", content: "Fix tests" },
      { role: "assistant", content: "I will inspect the tests." },
      { role: "tool", toolCallId: "call-1", content: "2 tests failed" },
    ]);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result[0])).toBe(true);
  });

  it("rejects malformed persisted messages rather than silently dropping them", () => {
    expect(() => readMissionTranscript([
      { sequence: 9, type: "mission.message", payload: { runId: "run-a", message: { role: "tool", content: "missing call ID" } } },
    ], "run-a")).toThrow("Tool transcript message is missing its call ID at journal sequence 9.");
  });

  it("requires a mission run ID", () => {
    expect(() => readMissionTranscript([], " ")).toThrow("A mission run ID is required.");
  });
});
