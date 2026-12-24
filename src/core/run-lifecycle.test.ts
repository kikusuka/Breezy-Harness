import { describe, expect, it } from "vitest";
import {
  canTransitionRun,
  createRun,
  transitionRun,
  type RunEvidence,
} from "./run-lifecycle";

const start = "2026-12-14T10:00:00.000Z";

const testEvidence: RunEvidence = {
  id: "test-suite-1",
  kind: "test",
  summary: "All required checks passed.",
  recordedAt: "2026-12-14T10:02:30.000Z",
};

describe("run lifecycle", () => {
  it("creates a run in the created state", () => {
    expect(createRun("run-1", start)).toEqual({
      id: "run-1",
      status: "created",
      revision: 0,
      configRevision: 0,
      createdAt: start,
      updatedAt: start,
      evidence: [],
    });
  });

  it("captures the effective configuration revision at run creation", () => {
    expect(createRun("run-config", start, 12).configRevision).toBe(12);
    expect(() => createRun("run-config", start, -1)).toThrow("non-negative safe integer");
    expect(() => createRun("run-config", start, 1.5)).toThrow("non-negative safe integer");
  });

  it("advances through legal transitions without mutating the previous snapshot", () => {
    const created = createRun("run-1", start);
    const planned = transitionRun(created, "planned", {
      at: "2026-12-14T10:01:00.000Z",
    });

    expect(planned.status).toBe("planned");
    expect(planned.revision).toBe(1);
    expect(created.status).toBe("created");
    expect(created.revision).toBe(0);
  });

  it("rejects skipping directly from created to running", () => {
    expect(() => transitionRun(createRun("run-1", start), "running", {
      at: "2026-12-14T10:01:00.000Z",
    })).toThrow("Invalid run transition: created -> running.");
  });

  it("requires verification evidence before completion", () => {
    const verifying = transitionRun(
      transitionRun(
        transitionRun(createRun("run-1", start), "planned", {
          at: "2026-12-14T10:01:00.000Z",
        }),
        "running",
        { at: "2026-12-14T10:02:00.000Z" },
      ),
      "verifying",
      { at: "2026-12-14T10:03:00.000Z" },
    );

    expect(() => transitionRun(verifying, "completed", {
      at: "2026-12-14T10:04:00.000Z",
    })).toThrow("without test, build, runtime, or review evidence.");

    const manualOnly: RunEvidence = {
      id: "manual-note-1",
      kind: "manual",
      summary: "Looks good to me.",
      recordedAt: "2026-12-14T10:04:00.000Z",
    };
    expect(() => transitionRun(verifying, "completed", {
      at: "2026-12-14T10:05:00.000Z",
      evidence: [manualOnly],
    })).toThrow("without test, build, runtime, or review evidence.");

    const completed = transitionRun(verifying, "completed", {
      at: "2026-12-14T10:05:00.000Z",
      evidence: [testEvidence],
    });
    expect(completed.status).toBe("completed");
    expect(completed.evidence).toEqual([testEvidence]);
  });

  it("rejects evidence recorded after the transition", () => {
    const verifying = transitionRun(
      transitionRun(
        transitionRun(createRun("run-1", start), "planned", {
          at: "2026-12-14T10:01:00.000Z",
        }),
        "running",
        { at: "2026-12-14T10:02:00.000Z" },
      ),
      "verifying",
      { at: "2026-12-14T10:03:00.000Z" },
    );
    expect(() => transitionRun(verifying, "completed", {
      at: "2026-12-14T10:05:00.000Z",
      evidence: [{ ...testEvidence, recordedAt: "2026-12-14T10:06:00.000Z" }],
    })).toThrow("Evidence cannot be recorded after the transition");
  });

  it("keeps terminal states terminal", () => {
    const completed = transitionRun(
      transitionRun(
        transitionRun(
          transitionRun(createRun("run-1", start), "planned", {
            at: "2026-12-14T10:01:00.000Z",
          }),
          "running",
          { at: "2026-12-14T10:02:00.000Z" },
        ),
        "verifying",
        { at: "2026-12-14T10:03:00.000Z", evidence: [testEvidence] },
      ),
      "completed",
      { at: "2026-12-14T10:04:00.000Z" },
    );

    expect(() => transitionRun(completed, "running", {
      at: "2026-12-14T10:05:00.000Z",
    })).toThrow("Invalid run transition: completed -> running.");
  });

  it("rejects timestamps that move backwards", () => {
    const planned = transitionRun(createRun("run-1", start), "planned", {
      at: "2026-12-14T10:02:00.000Z",
    });

    expect(() => transitionRun(planned, "running", {
      at: "2026-12-14T10:01:00.000Z",
    })).toThrow("A run transition cannot move its timestamp backwards.");
  });

  it("rejects duplicate evidence IDs", () => {
    const verifying = transitionRun(
      transitionRun(
        transitionRun(createRun("run-1", start), "planned", {
          at: "2026-12-14T10:01:00.000Z",
        }),
        "running",
        { at: "2026-12-14T10:02:00.000Z" },
      ),
      "verifying",
      { at: "2026-12-14T10:03:00.000Z", evidence: [testEvidence] },
    );

    expect(() => transitionRun(verifying, "completed", {
      at: "2026-12-14T10:05:00.000Z",
      evidence: [testEvidence],
    })).toThrow("Evidence IDs must be unique within a run.");
  });

  it("exposes transition availability without changing state", () => {
    expect(canTransitionRun("running", "verifying")).toBe(true);
    expect(canTransitionRun("waiting", "paused")).toBe(true);
    expect(canTransitionRun("created", "completed")).toBe(false);
    expect(canTransitionRun("completed", "running")).toBe(false);
  });
});
