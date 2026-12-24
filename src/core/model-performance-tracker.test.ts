import { describe, expect, it, vi } from "vitest";
import { createModelPerformanceTracker, type ModelOutcomeJournal } from "./model-performance-tracker";

function createJournal(initial: { sequence: number; type: string; payload: unknown; at?: string }[] = []) {
  const records = [...initial];
  const journal: ModelOutcomeJournal = {
    append: vi.fn(async (type: string, payload: unknown, at?: string) => {
      records.push({ sequence: records.length + 1, type, payload, at });
      return records[records.length - 1];
    }),
    snapshot: () => records,
  };
  return journal;
}

const outcome = (overrides: Partial<Parameters<ReturnType<typeof createModelPerformanceTracker>["record"]>[0]> = {}) => ({
  id: "outcome-1",
  providerId: "ollama",
  modelId: "model-a",
  taskKind: "coding" as const,
  succeeded: true,
  verified: true,
  recordedAt: "2026-12-24T00:00:00.000Z",
  ...overrides,
});

describe("durable model performance tracker", () => {
  it("records verified outcomes before exposing them to adaptation", async () => {
    const journal = createJournal();
    const tracker = createModelPerformanceTracker(journal);
    await tracker.record(outcome());
    expect(journal.append).toHaveBeenCalledWith("model.outcome.recorded", outcome(), outcome().recordedAt);
    expect(tracker.getOutcomes("ollama", "model-a", "coding")).toEqual([
      { taskKind: "coding", succeeded: true, verified: true },
    ]);
  });

  it("keeps histories isolated by provider, model and task kind", async () => {
    const tracker = createModelPerformanceTracker(createJournal());
    await tracker.record(outcome());
    await tracker.record(outcome({ id: "outcome-2", taskKind: "research" }));
    await tracker.record(outcome({ id: "outcome-3", providerId: "other" }));
    expect(tracker.getOutcomes("ollama", "model-a", "coding")).toHaveLength(1);
    expect(tracker.getOutcomes("ollama", "model-a", "research")).toHaveLength(1);
    expect(tracker.getOutcomes("other", "model-a", "coding")).toHaveLength(1);
  });

  it("replays recorded outcomes after reopening", async () => {
    const firstJournal = createJournal();
    const first = createModelPerformanceTracker(firstJournal);
    await first.record(outcome());
    const second = createModelPerformanceTracker(firstJournal);
    expect(second.getOutcomes("ollama", "model-a", "coding")).toHaveLength(1);
  });

  it("rejects duplicate IDs and malformed records", async () => {
    const tracker = createModelPerformanceTracker(createJournal());
    await tracker.record(outcome());
    await expect(tracker.record(outcome())).rejects.toThrow("unique");
    const corrupt = createJournal([{ sequence: 1, type: "model.outcome.recorded", payload: { ...outcome(), succeeded: "yes" } }]);
    expect(() => createModelPerformanceTracker(corrupt)).toThrow("Invalid or duplicate");
  });

  it("does not treat a model self-report as a successful verification by default", async () => {
    const tracker = createModelPerformanceTracker(createJournal());
    await tracker.record(outcome({ verified: false }));
    expect(tracker.getOutcomes("ollama", "model-a", "coding")[0].verified).toBe(false);
  });

  it("caps retained samples per profile", async () => {
    const tracker = createModelPerformanceTracker(createJournal());
    for (let index = 0; index < 105; index += 1) {
      await tracker.record(outcome({ id: `outcome-${index}` }));
    }
    expect(tracker.getOutcomes("ollama", "model-a", "coding")).toHaveLength(100);
  });
});
