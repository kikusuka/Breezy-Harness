import { describe, expect, it, vi } from "vitest";
import { runMissionTeam } from "./mission-team";

const tasks = [
  { id: "research", title: "Research", objective: "Find relevant evidence." },
  { id: "review", title: "Review", objective: "Review the evidence." },
  { id: "synthesis", title: "Synthesis", objective: "Combine the findings." },
];

describe("runMissionTeam", () => {
  it("runs workers sequentially when sequential execution is selected", async () => {
    let active = 0;
    let peak = 0;
    const results = await runMissionTeam({
      tasks,
      contextMode: "isolated",
      executionMode: "sequential",
      signal: new AbortController().signal,
      runWorker: async ({ task }) => {
        active++;
        peak = Math.max(peak, active);
        await Promise.resolve();
        active--;
        return task.title + " complete";
      },
    });
    expect(peak).toBe(1);
    expect(results.map(item => item.taskId)).toEqual(["research", "review", "synthesis"]);
  });

  it("runs workers concurrently when parallel execution is selected", async () => {
    let active = 0;
    let peak = 0;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const work = runMissionTeam({
      tasks,
      contextMode: "isolated",
      executionMode: "parallel",
      maxParallelWorkers: 2,
      signal: new AbortController().signal,
      runWorker: async ({ task }) => {
        active++;
        peak = Math.max(peak, active);
        if (active === 2) release();
        await gate;
        active--;
        return task.title + " complete";
      },
    });
    const results = await work;
    expect(peak).toBe(2);
    expect(results).toHaveLength(3);
  });

  it("shares context only when shared context is selected", async () => {
    const observed: string[][] = [];
    const run = (contextMode: "isolated" | "shared") => runMissionTeam({
      tasks: [tasks[0]],
      contextMode,
      executionMode: "sequential",
      sharedContext: ["Lead finding A", "Lead finding B"],
      signal: new AbortController().signal,
      runWorker: async ({ context }) => {
        observed.push([...context]);
        return "done";
      },
    });
    await run("isolated");
    await run("shared");
    expect(observed).toEqual([[], ["Lead finding A", "Lead finding B"]]);
  });

  it("waits for the parent mission to resume before starting workers", async () => {
    let release!: () => void;
    const resumed = new Promise<void>(resolve => { release = resolve; });
    let paused = true;
    const runWorker = vi.fn(async () => "done");
    const work = runMissionTeam({
      tasks: [tasks[0]],
      contextMode: "isolated",
      executionMode: "sequential",
      signal: new AbortController().signal,
      waitIfPaused: async () => { if (paused) await resumed; },
      runWorker,
    });
    await Promise.resolve();
    expect(runWorker).not.toHaveBeenCalled();
    paused = false;
    release();
    await expect(work).resolves.toHaveLength(1);
    expect(runWorker).toHaveBeenCalledOnce();
  });

  it("records worker lifecycle events", async () => {
    const record = vi.fn(async (_event: {
      type: "mission.worker.started" | "mission.worker.completed" | "mission.worker.failed";
      taskId: string; summary?: string; error?: string;
    }) => undefined);
    await runMissionTeam({
      tasks: [tasks[0]],
      contextMode: "isolated",
      executionMode: "sequential",
      signal: new AbortController().signal,
      record,
      runWorker: async () => "Evidence gathered.",
    });
    expect(record.mock.calls.map(([event]) => event.type)).toEqual([
      "mission.worker.started",
      "mission.worker.completed",
    ]);
  });

  it("rejects duplicate task IDs before dispatch", async () => {
    const runWorker = vi.fn(async () => "done");
    await expect(runMissionTeam({
      tasks: [tasks[0], { ...tasks[1], id: tasks[0].id }],
      contextMode: "isolated",
      executionMode: "parallel",
      signal: new AbortController().signal,
      runWorker,
    })).rejects.toThrow("Worker task IDs must be unique.");
    expect(runWorker).not.toHaveBeenCalled();
  });

  it("does not start workers after cancellation", async () => {
    const controller = new AbortController();
    controller.abort();
    const runWorker = vi.fn(async () => "done");
    await expect(runMissionTeam({
      tasks,
      contextMode: "isolated",
      executionMode: "parallel",
      signal: controller.signal,
      runWorker,
    })).rejects.toThrow("cancelled");
    expect(runWorker).not.toHaveBeenCalled();
  });

  it("stops scheduling remaining tasks after a worker fails", async () => {
    const runWorker = vi.fn(async ({ task }: { task: { id: string } }) => {
      if (task.id === "research") throw new Error("worker error");
      return "done";
    });
    await expect(runMissionTeam({
      tasks,
      contextMode: "isolated",
      executionMode: "sequential",
      signal: new AbortController().signal,
      runWorker,
    })).rejects.toThrow("worker error");
    expect(runWorker).toHaveBeenCalledTimes(1);
  });
});
