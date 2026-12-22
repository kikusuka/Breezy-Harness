export type RunStatus =
  | "created"
  | "planned"
  | "running"
  | "paused"
  | "waiting"
  | "replanning"
  | "verifying"
  | "completed"
  | "failed"
  | "cancelled";

export type EvidenceKind = "test" | "build" | "review" | "runtime" | "manual";

export interface RunEvidence {
  readonly id: string;
  readonly kind: EvidenceKind;
  readonly summary: string;
  readonly recordedAt: string;
}

export interface RunSnapshot {
  readonly id: string;
  readonly status: RunStatus;
  readonly revision: number;
  /** Effective configuration revision captured when this run is created. */
  readonly configRevision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly evidence: readonly RunEvidence[];
}

export interface TransitionOptions {
  readonly at?: string;
  readonly evidence?: readonly RunEvidence[];
}

const allowedTransitions: Readonly<Record<RunStatus, readonly RunStatus[]>> = {
  created: ["planned", "failed", "cancelled"],
  planned: ["running", "failed", "cancelled"],
  running: ["paused", "waiting", "replanning", "verifying", "failed", "cancelled"],
  paused: ["running", "replanning", "failed", "cancelled"],
  waiting: ["running", "replanning", "failed", "cancelled"],
  replanning: ["running", "paused", "waiting", "failed", "cancelled"],
  verifying: ["completed", "replanning", "failed", "cancelled"],
  completed: [],
  failed: [],
  cancelled: [],
};

function assertTimestamp(value: string, field: string): void {
  if (!value.trim() || Number.isNaN(Date.parse(value))) {
    throw new Error(`Invalid ${field} timestamp: expected a parseable date string.`);
  }
}

export function createRun(id: string, at = new Date().toISOString(), configRevision = 0): RunSnapshot {
  if (!id.trim()) {
    throw new Error("A run ID is required.");
  }

  assertTimestamp(at, "creation");
  if (!Number.isSafeInteger(configRevision) || configRevision < 0) {
    throw new Error("A run configuration revision must be a non-negative safe integer.");
  }

  return {
    id,
    status: "created",
    revision: 0,
    configRevision,
    createdAt: at,
    updatedAt: at,
    evidence: [],
  };
}

/**
 * Applies one legal lifecycle transition without mutating the input snapshot.
 *
 * This is a deterministic domain rule, not persistence or proof that the
 * attached evidence is trustworthy. The Runner and verification layer must
 * produce and validate evidence before a run is marked complete.
 */
export function transitionRun(
  run: RunSnapshot,
  nextStatus: RunStatus,
  options: TransitionOptions = {},
): RunSnapshot {
  if (!allowedTransitions[run.status].includes(nextStatus)) {
    throw new Error(`Invalid run transition: ${run.status} -> ${nextStatus}.`);
  }

  const at = options.at ?? new Date().toISOString();
  assertTimestamp(at, "transition");

  if (Date.parse(at) < Date.parse(run.updatedAt)) {
    throw new Error("A run transition cannot move its timestamp backwards.");
  }

  const addedEvidence = options.evidence ?? [];
  for (const item of addedEvidence) {
    if (!item.id.trim() || !item.summary.trim()) {
      throw new Error("Evidence requires a non-empty ID and summary.");
    }
    assertTimestamp(item.recordedAt, "evidence");
  }

  const evidence = [...run.evidence, ...addedEvidence];
  const evidenceIds = evidence.map((item) => item.id);
  if (new Set(evidenceIds).size !== evidenceIds.length) {
    throw new Error("Evidence IDs must be unique within a run.");
  }

  if (nextStatus === "completed" && evidence.length === 0) {
    throw new Error("A run cannot be completed without recorded evidence.");
  }

  return {
    ...run,
    status: nextStatus,
    revision: run.revision + 1,
    updatedAt: at,
    evidence,
  };
}

export function canTransitionRun(from: RunStatus, to: RunStatus): boolean {
  return allowedTransitions[from].includes(to);
}
