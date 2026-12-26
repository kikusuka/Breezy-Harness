import { describe, expect, it, vi } from "vitest";
import { MissionAgentLoop, type MissionMessage, type MissionModel, type MissionToolExecutor, type MissionVerifier } from "./mission-agent-loop";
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
    expect((await loop.review(handle.runId)).status).toBe("completed");
    expect(verify).toHaveBeenCalledOnce();
    await loop.close();
  });
  it("fails closed when verification returns no evidence", async () => {
    const loop = setup({ next: async () => ({ kind: "final", summary: "Done." }) }, { verify: async () => [] });
    const handle = await loop.start({ id: "mission-2", title: "Check", objective: "Check project." });
    expect((await handle.completion).status).toBe("failed");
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
  it("journals tool-dispatch intent before invoking a side-effecting tool", async () => {
    const journal = createJournal();
    const order: string[] = [];
    const loop = new MissionAgentLoop({
      journal,
      model: { next: vi.fn()
        .mockResolvedValueOnce({ kind: "tool_calls", calls: [
          { id: "call-intent", name: "write_file", arguments: { path: "note.txt", content: "hello" } },
        ] })
        .mockResolvedValueOnce({ kind: "final", summary: "The note was written." }) },
      tools: { execute: async () => { order.push("dispatch"); return "written"; } },
      verifier: { verify: async () => [{ id: "verified", kind: "test", summary: "The write was independently checked.", recordedAt: new Date(Date.now() - 100).toISOString() }] },
      createId: () => "run-intent",
      maxTurns: 2,
    });
    const handle = await loop.start({ id: "mission-intent", title: "Write note", objective: "Write note.txt." });
    expect((await handle.completion).status).toBe("verifying");
    expect((await loop.review(handle.runId)).status).toBe("completed");
    const events = journal.snapshot().map(event => event.type);
    expect(events.indexOf("mission.tool-dispatch-started")).toBeGreaterThan(-1);
    expect(events.indexOf("mission.tool-dispatch-started")).toBeLessThan(events.indexOf("mission.tool-result"));
    const transcript = journal.snapshot().filter(event => event.type === "mission.message").map(event => (event.payload as { message: { role: string; content: string } }).message);
    expect(transcript.map(message => message.role)).toEqual(["user", "assistant", "tool", "assistant"]);
    expect(transcript[0].content).toBe("Write note.txt.");
    expect(transcript[2].content).toBe("written");
    expect(order).toEqual(["dispatch"]);
    await loop.close();
  });
  it("pauses a waiting mission for workspace changes and resumes it explicitly", async () => {
    const loop = new MissionAgentLoop({
      journal: createJournal(),
      model: { next: vi.fn()
        .mockResolvedValueOnce({ kind: "needs_input", question: "Which target should I use?" })
        .mockResolvedValueOnce({ kind: "final", summary: "Completed with the supplied target." }) },
      tools: { execute: async () => "unused" },
      verifier: { verify: async () => [{ id: "evidence", kind: "test", summary: "Checked.", recordedAt: new Date().toISOString() }] },
      createId: () => "run-pause-waiting",
    });
    const handle = await loop.start({ id: "mission-pause-waiting", title: "Wait", objective: "Need one detail." });
    for (let attempt = 0; attempt < 20 && loop.get(handle.runId)?.status !== "waiting"; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    expect(loop.get(handle.runId)?.status).toBe("waiting");
    await loop.pause(handle.runId);
    expect(loop.get(handle.runId)?.status).toBe("paused");
    await loop.resume(handle.runId, "Use the current project.");
    expect((await handle.completion).status).toBe("verifying");
    await loop.close();
  });
  it("resumes all concurrent worker checkpoints after a parent pause", async () => {
    let markStarted!: () => void;
    let allowWaiters!: () => void;
    const started = new Promise<void>(resolve => { markStarted = resolve; });
    const gate = new Promise<void>(resolve => { allowWaiters = resolve; });
    const loop = new MissionAgentLoop({
      journal: createJournal(),
      model: {
        next: vi.fn()
          .mockResolvedValueOnce({ kind: "tool_calls", calls: [
            { id: "worker-a", name: "read_file", arguments: { path: "a.txt" } },
          ] })
          .mockResolvedValueOnce({ kind: "final", summary: "Both worker checkpoints resumed." }),
      },
      tools: {
        async execute(_call, _signal, _history, waitIfPaused) {
          markStarted();
          await gate;
          await Promise.all([waitIfPaused!(), waitIfPaused!()]);
          return "read complete";
        },
      },
      verifier: { verify: async () => [{
        id: "evidence", kind: "runtime", summary: "Read operation verified.", recordedAt: new Date().toISOString(),
      }] },
      createId: () => "run-concurrent-pause",
    });
    const handle = await loop.start({ id: "mission-concurrent-pause", title: "Pause team", objective: "Wait at two worker checkpoints." });
    await started;
    await loop.pause(handle.runId);
    allowWaiters();
    for (let attempt = 0; attempt < 20 && loop.get(handle.runId)?.status !== "paused"; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    expect(loop.get(handle.runId)?.status).toBe("paused");
    await loop.resume(handle.runId);
    expect((await handle.completion).status).toBe("verifying");
    await loop.close();
  });

  it("rejects duplicate tool call IDs before a second dispatch", async () => {
    const execute = vi.fn(async () => "first result");
    const loop = new MissionAgentLoop({
      journal: createJournal(),
      model: { next: async () => ({ kind: "tool_calls", calls: [
        { id: "duplicate", name: "read_file", arguments: { path: "a.txt" } },
        { id: "duplicate", name: "write_file", arguments: { path: "b.txt", content: "x" } },
      ] }) },
      tools: { execute },
      verifier: { verify: async () => [] },
      createId: () => "run-duplicate-call",
    });
    const handle = await loop.start({ id: "mission-duplicate-call", title: "Check IDs", objective: "Check tool IDs." });
    expect((await handle.completion).status).toBe("failed");
    expect(execute).toHaveBeenCalledOnce();
    await loop.close();
  });
  it("persists failed tool output in the recoverable transcript", async () => {
    const journal = createJournal();
    const loop = new MissionAgentLoop({
      journal,
      model: { next: async () => ({ kind: "tool_calls", calls: [
        { id: "call-failed", name: "write_file", arguments: { path: "note.txt", content: "hello" } },
      ] }) },
      tools: { execute: async () => { throw new Error("approval denied"); } },
      verifier: { verify: async () => [] },
      createId: () => "run-failed-tool",
    });
    const handle = await loop.start({ id: "mission-failed-tool", title: "Write note", objective: "Write note.txt." });
    expect((await handle.completion).status).toBe("failed");
    const transcript = journal.snapshot().filter(event => event.type === "mission.message")
      .map(event => (event.payload as { message: { role: string; content: string } }).message);
    expect(transcript.at(-1)).toMatchObject({ role: "tool", content: "Tool failed: approval denied" });
    await loop.close();
  });
  it("reports a tool dispatch without a durable result as uncertain after restart", async () => {
    const journal = createJournal();
    await journal.append("mission.tool-dispatch-started", {
      runId: "run-interrupted", callId: "call-interrupted", tool: "write_file",
    });
    const loop = new MissionAgentLoop({
      journal,
      model: { next: async () => ({ kind: "final", summary: "No replay should occur." }) },
      tools: { execute: vi.fn(async () => "unexpected replay") },
      verifier: { verify: async () => [] },
    });
    expect(loop.listUnresolvedToolDispatches()).toEqual([{
      runId: "run-interrupted", callId: "call-interrupted", tool: "write_file",
    }]);
    await journal.append("mission.tool-dispatch-reconciled", {
      runId: "run-interrupted", callId: "call-interrupted", outcome: "applied",
    });
    expect(loop.listUnresolvedToolDispatches()).toEqual([]);
    await loop.close();
  });
  it("rejects invalid mission input", async () => {
    const loop = setup({ next: async () => ({ kind: "final", summary: "ok" }) });
    await expect(loop.start({ id: "m", title: " ", objective: "x" })).rejects.toThrow(/Mission title/);
    await loop.close();
  });
  it("resumes a paused durable run from its journal without replaying prior tools", async () => {
    const journal = createJournal();
    const coordinator = createDurableRunCoordinator(journal);
    await coordinator.create("run-restart");
    await coordinator.transition("run-restart", "planned");
    await coordinator.transition("run-restart", "running");
    await journal.append("mission.created", {
      runId: "run-restart",
      mission: { id: "mission-restart", title: "Continue work", objective: "Inspect the project." },
    });
    await journal.append("mission.message", {
      runId: "run-restart", message: { role: "user", content: "Inspect the project." },
    });
    await journal.append("mission.model-turn", { runId: "run-restart", turn: 1, kind: "tool_calls" });
    await journal.append("mission.message", {
      runId: "run-restart", message: { role: "assistant", content: "prior tool call" },
    });
    await journal.append("mission.tool-dispatch-started", {
      runId: "run-restart", callId: "prior-call", tool: "read_file",
    });
    await journal.append("mission.tool-result", {
      runId: "run-restart", callId: "prior-call", tool: "read_file", output: "previous result",
    });
    await journal.append("mission.message", {
      runId: "run-restart", message: { role: "tool", toolCallId: "prior-call", content: "previous result" },
    });
    await coordinator.transition("run-restart", "paused");

    const execute = vi.fn(async () => "must not replay");
    const model = { next: vi.fn(async ({ history }: { history: readonly MissionMessage[] }) => {
      expect(history.map((message: MissionMessage) => message.content)).toContain("previous result");
      return { kind: "final" as const, summary: "Continued from recovered history." };
    }) };
    const loop = new MissionAgentLoop({
      journal, coordinator, model, tools: { execute },
      verifier: { verify: async () => [{
        id: "recovery-evidence", kind: "runtime", summary: "Recovered run verified.", recordedAt: new Date().toISOString(),
      }] },
      createId: () => "review-id",
    });

    const handle = await loop.resumeExisting("run-restart");
    expect((await handle.completion).status).toBe("verifying");
    expect(model.next).toHaveBeenCalledOnce();
    expect(execute).not.toHaveBeenCalled();
    await loop.close();
    await coordinator.close();
  });

});
