import { describe, expect, it } from "vitest";
import {
  createDurableRunCoordinator,
  type RunEventJournal,
} from "./durable-run-coordinator";
import type { RunStatus, TransitionOptions } from "./run-lifecycle";

function memoryJournal(initial: Array<{ sequence: number; type: string; payload: unknown }> = []) {
  const records = [...initial];
  let closed = false;
  const journal: RunEventJournal = {
    async append(type, payload) {
      if (closed) throw new Error("closed");
      const record = { sequence: records.length + 1, type, payload };
      records.push(record);
      return record;
    },
    snapshot: () => [...records],
    async close() { closed = true; },
  };
  return journal;
}

describe("durable run coordinator", () => {
  it("persists creation and legal transitions before exposing updated snapshots", async () => {
    const journal = memoryJournal();
    const coordinator = createDurableRunCoordinator(journal);
    const created = await coordinator.create("run-1", { at: "2026-12-23T00:00:00.000Z", configRevision: 4 });
    expect(created.status).toBe("created");
    const planned = await coordinator.transition("run-1", "planned", { at: "2026-12-23T00:00:01.000Z" });
    expect(planned.revision).toBe(1);
    expect(coordinator.get("run-1")?.status).toBe("planned");
    expect(journal.snapshot().map((event) => event.type)).toEqual(["run.created", "run.transitioned"]);
    await coordinator.close();
  });

  it("replays journal events into the same run snapshot after restart", async () => {
    const journal = memoryJournal();
    const first = createDurableRunCoordinator(journal);
    await first.create("run-2", { at: "2026-12-23T00:00:00.000Z", configRevision: 2 });
    await first.transition("run-2", "planned", { at: "2026-12-23T00:00:01.000Z" });
    await first.transition("run-2", "running", { at: "2026-12-23T00:00:02.000Z" });
    const events = journal.snapshot();
    // Simulate process restart: the new coordinator replays the durable records.
    const recovered = createDurableRunCoordinator(memoryJournal([...events]));
    expect(recovered.get("run-2")).toMatchObject({
      id: "run-2", status: "running", revision: 2, configRevision: 2,
    });
    await first.close();
    await recovered.close();
  });

  it("serializes concurrent transitions and rejects illegal lifecycle changes", async () => {
    const coordinator = createDurableRunCoordinator(memoryJournal());
    await coordinator.create("run-3", { at: "2026-12-23T00:00:00.000Z" });
    await coordinator.transition("run-3", "planned", { at: "2026-12-23T00:00:01.000Z" });
    const results = await Promise.allSettled([
      coordinator.transition("run-3", "running", { at: "2026-12-23T00:00:02.000Z" }),
      coordinator.transition("run-3", "cancelled", { at: "2026-12-23T00:00:03.000Z" }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(coordinator.get("run-3")?.revision).toBe(2);
    await coordinator.close();
  });

  it("does not update memory if journal persistence fails", async () => {
    const journal = memoryJournal();
    const coordinator = createDurableRunCoordinator({
      ...journal,
      append: async () => { throw new Error("disk unavailable"); },
    });
    await expect(coordinator.create("run-4")).rejects.toThrow("disk unavailable");
    expect(coordinator.get("run-4")).toBeUndefined();
    await coordinator.close();
  });

  it("rejects completion without evidence and unknown run IDs", async () => {
    const coordinator = createDurableRunCoordinator(memoryJournal());
    await coordinator.create("run-5", { at: "2026-12-23T00:00:00.000Z" });
    await coordinator.transition("run-5", "planned", { at: "2026-12-23T00:00:01.000Z" });
    await coordinator.transition("run-5", "running", { at: "2026-12-23T00:00:02.000Z" });
    await coordinator.transition("run-5", "verifying", { at: "2026-12-23T00:00:03.000Z" });
    await expect(coordinator.transition("run-5", "completed", { at: "2026-12-23T00:00:04.000Z" })).rejects.toThrow(/evidence/);
    await expect(coordinator.transition("missing", "failed")).rejects.toThrow(/Unknown run/);
    await coordinator.close();
  });
});
