import { describe, expect, it, vi } from "vitest";
import { MissionAgentLoop, type MissionModel, type MissionToolExecutor, type MissionVerifier } from "./mission-agent-loop";
import { createDurableRunCoordinator, type RunEventJournal } from "./durable-run-coordinator";

function createJournal(): RunEventJournal {
  const records: Array<{ sequence: number; type: string; payload: unknown }> = [];
  return {
    async append(type, payload) { const record = { sequence: records.length + 1, type, payload }; records.push(record); return record; },
    snapshot: () => [...records],
    async close() {},
  };
}
function setup(model: MissionModel, verifier?: MissionVerifier, tools?: MissionToolExecutor) {
  return new MissionAgentLoop({
    journal: createJournal(), model,
    tools: tools ?? { execute: async call => `executed ${call.name}` },
    verifier: verifier ?? { verify: async () => [{
      id: "verification-1", kind: "test", summary: "Independent checks passed.", recordedAt: new Date(Date.now() - 100).toISOString(),
    }] },
    createId: () => "run-1",
  });
}
describe("MissionAgentLoop", () => {
  it("executes tools and only completes after independent evidence", async () => {
    const model = { next: vi.fn()
      .mockResolvedValueOnce({ kind: "tool_calls", calls: [{ id: "call-1", name: "read_file", arguments: { path: "README.md" } }] })
      .mockResolvedValueOnce({ kind: "final", summary: "The project README is understood." }) };
    const verify = vi.fn(async () => [{
      id: "evidence-1", kind: "review" as const, summary: "Reviewed tool output and mission result.", recordedAt: new Date(Date.now() - 100).toISOString(),
    }]);
    const loop = setup(model, { verify });
    const handle = await loop.start({ id: "mission-1", title: "Inspect project", objective: "Read README.md." });
    expect((await handle.completion).status).toBe("verifying");
    expect(verify).toHaveBeenCalledOnce();
    const reviewed = await loop.completeReview(handle.runId, {
      id: "review-1", kind: "review", summary: "User reviewed the result.",
      recordedAt: new Date().toISOString(),
    });
    expect(reviewed.status).toBe("completed");
    await loop.close();
  });
  it("waits for explicit user review even when automated evidence is unavailable", async () => {
    const loop = setup({ next: async () => ({ kind: "final", summary: "Done." }) }, { verify: async () => [] });
    const handle = await loop.start({ id: "mission-2", title: "Check", objective: "Check project." });
    expect((await handle.completion).status).toBe("verifying");
    await expect(loop.completeReview(handle.runId, {
      id: "bad-review", kind: "manual", summary: "Not a review record.",
      recordedAt: new Date().toISOString(),
    })).rejects.toThrow(/explicit review/);
    const completed = await loop.completeReview(handle.runId, {
      id: "review-2", kind: "review", summary: "User inspected the result.",
      recordedAt: new Date().toISOString(),
    });
    expect(completed.status).toBe("completed");
    await loop.close();
  });
  it("enforces tool-call limits before dispatch", async () => {
    const execute = vi.fn(async () => "ok");
    const loop = new MissionAgentLoop({
      journal: createJournal(),
      model: { next: async () => ({ kind: "tool_calls", calls: [
        { id: "1", name: "read_file", arguments: {} }, { id: "2", name: "read_file", arguments: {} },
      ] }) },
      tools: { execute },
      verifier: { verify: async () => [] },
      createId: () => "run-1",
      maxToolCalls: 1,
    });
    const handle = await loop.start({ id: "mission-3", title: "Limit", objective: "Do work." });
    expect((await handle.completion).status).toBe("failed");
    expect(execute).not.toHaveBeenCalled();
    await loop.close();
  });
  it("cancels a running model request through its AbortSignal", async () => {
    let observed: AbortSignal | undefined;
    let markStarted!: () => void;
    const started = new Promise<void>(resolve => { markStarted = resolve; });
    const loop = setup({ next: async ({ signal }) => {
      observed = signal;
      markStarted();
      return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
    } });
    const handle = await loop.start({ id: "mission-4", title: "Cancel", objective: "Wait." });
    await started;
    const result = await loop.cancel(handle.runId);
    expect(result.status).toBe("cancelled");
    expect(observed?.aborted).toBe(true);
    await loop.close();
  });
  it("rejects invalid mission input", async () => {
    const loop = setup({ next: async () => ({ kind: "final", summary: "ok" }) });
    await expect(loop.start({ id: "m", title: " ", objective: "x" })).rejects.toThrow(/Mission title/);
    await loop.close();
  });
  it("does not close a coordinator owned by the shared runtime", async () => {
    const journal = createJournal();
    const baseCoordinator = createDurableRunCoordinator(journal);
    const close = vi.fn(async () => {});
    const sharedCoordinator = { ...baseCoordinator, close };
    const loop = new MissionAgentLoop({
      journal,
      coordinator: sharedCoordinator,
      model: { next: async () => ({ kind: "final", summary: "Ready for review." }) },
      tools: { execute: async () => "unused" },
      verifier: { verify: async () => [{
        id: "shared-evidence", kind: "test", summary: "Checks passed.",
        recordedAt: new Date(Date.now() - 100).toISOString(),
      }] },
      createId: () => "shared-run",
    });
    const handle = await loop.start({ id: "shared-mission", title: "Shared runtime", objective: "Inspect." });
    expect((await handle.completion).status).toBe("verifying");
    await loop.completeReview(handle.runId, {
      id: "shared-review", kind: "review", summary: "Reviewed.",
      recordedAt: new Date().toISOString(),
    });
    await loop.close();
    expect(sharedCoordinator.list().some(run => run.id === "shared-run" && run.status === "completed")).toBe(true);
    expect(close).not.toHaveBeenCalled();
    await baseCoordinator.close();
  });

  it("journals dispatch intent before execution and marks failed dispatch uncertain", async () => {
    const records: Array<{ sequence: number; type: string; payload: unknown }> = [];
    const journal: RunEventJournal = {
      async append(type, payload) {
        const record = { sequence: records.length + 1, type, payload };
        records.push(record);
        return record;
      },
      snapshot: () => [...records],
      async close() {},
    };
    const loop = new MissionAgentLoop({
      journal,
      model: { next: async () => ({
        kind: "tool_calls",
        calls: [{ id: "call-uncertain", name: "write_file", arguments: { path: "output.txt" } }],
      }) },
      tools: { execute: async () => { throw new Error("Runner connection lost."); } },
      verifier: { verify: async () => [] },
      createId: () => "uncertain-run",
    });
    const handle = await loop.start({ id: "uncertain-mission", title: "Write output", objective: "Write output.txt." });
    expect((await handle.completion).status).toBe("failed");
    const intentIndex = records.findIndex(record => record.type === "mission.tool-dispatch.intent");
    const uncertainIndex = records.findIndex(record => record.type === "mission.tool-dispatch.uncertain");
    expect(intentIndex).toBeGreaterThan(-1);
    expect(uncertainIndex).toBeGreaterThan(intentIndex);
    await loop.close();
  });

});
