import { describe, expect, it, vi } from "vitest";
import { RunCoordinator } from "./run-coordinator";

function setup() {
  let id = 0;
  let tick = 0;
  const journal = { append: vi.fn(async () => ({})) };
  const coordinator = new RunCoordinator({
    journal,
    createId: () => `run-${++id}`,
    now: () => new Date(Date.UTC(2026, 11, 23, 0, 0, tick++)).toISOString(),
  });
  return { coordinator, journal };
}

describe("RunCoordinator", () => {
  it("persists creation and each state transition before publishing it", async () => {
    const { coordinator, journal } = setup();
    const created = await coordinator.create(3);
    expect(created.status).toBe("created");
    expect(journal.append).toHaveBeenCalledWith("run.created", expect.objectContaining({ run: created }), created.createdAt);
    const started = await coordinator.start(created.id);
    expect(started.status).toBe("running");
    expect(started.revision).toBe(2);
    expect(journal.append).toHaveBeenCalledTimes(3);
  });

  it("keeps the in-memory snapshot unchanged when journal persistence fails", async () => {
    const { coordinator, journal } = setup();
    const created = await coordinator.create();
    journal.append.mockRejectedValueOnce(new Error("disk unavailable"));
    await expect(coordinator.start(created.id)).rejects.toThrow("disk unavailable");
    expect(coordinator.get(created.id)).toMatchObject({ status: "created", revision: 0 });
  });

  it("serializes concurrent transitions for one run", async () => {
    const { coordinator } = setup();
    const created = await coordinator.create();
    await coordinator.start(created.id);
    const [paused, resumed] = await Promise.all([
      coordinator.pause(created.id),
      coordinator.resume(created.id),
    ]);
    expect(paused.status).toBe("paused");
    expect(resumed.status).toBe("running");
    expect(resumed.revision).toBe(paused.revision + 1);
  });

  it("records redirects and returns to the prior control state", async () => {
    const { coordinator, journal } = setup();
    const run = await coordinator.create();
    await coordinator.start(run.id);
    const redirected = await coordinator.redirect(run.id, "Focus on the failing parser test.");
    expect(redirected.status).toBe("running");
    expect(coordinator.getRedirects(run.id)).toHaveLength(1);
    expect(journal.append).toHaveBeenCalledWith("run.redirected", expect.objectContaining({
      runId: run.id, instruction: "Focus on the failing parser test.",
    }), expect.any(String));
  });

  it("requires evidence before completion and records terminal outcomes", async () => {
    const { coordinator } = setup();
    const run = await coordinator.create();
    await coordinator.start(run.id);
    await expect(coordinator.complete(run.id, [])).rejects.toThrow("requires evidence");
    const completed = await coordinator.complete(run.id, [{
      id: "evidence-1", kind: "test", summary: "Targeted tests passed.",
      recordedAt: "2026-12-23T00:00:00.000Z",
    }]);
    expect(completed.status).toBe("completed");
    expect(completed.evidence).toHaveLength(1);
    await expect(coordinator.cancel(run.id)).rejects.toThrow("Invalid run transition");
  });

  it("rejects invalid control requests and unknown runs", async () => {
    const { coordinator } = setup();
    await expect(coordinator.pause("missing")).rejects.toThrow("Unknown run");
    const run = await coordinator.create();
    await expect(coordinator.redirect(run.id, " ")).rejects.toThrow("redirect instruction");
    await expect(coordinator.wait(run.id, "approval")).rejects.toThrow("Invalid run transition");
  });
});
