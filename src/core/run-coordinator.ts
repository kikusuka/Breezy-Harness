import {
  createRun,
  transitionRun,
  type RunEvidence,
  type RunSnapshot,
  type RunStatus,
} from "./run-lifecycle";

export interface RunEventJournal {
  append(type: string, payload: unknown, at?: string): Promise<unknown>;
}

export interface RunCoordinatorOptions {
  readonly journal: RunEventJournal;
  readonly createId: () => string;
  readonly now?: () => string;
}

export interface RunRedirect {
  readonly instruction: string;
  readonly at: string;
}

/**
 * Coordinates validated run-state transitions and records each transition
 * before publishing it to readers. This is a lifecycle primitive, not an
 * agent executor: callers must connect real Runner/model work and only attach
 * evidence produced by those systems.
 */
export class RunCoordinator {
  private readonly runs = new Map<string, RunSnapshot>();
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly redirects = new Map<string, RunRedirect[]>();
  private readonly journal: RunEventJournal;
  private readonly createId: () => string;
  private readonly now: () => string;

  constructor(options: RunCoordinatorOptions) {
    this.journal = options.journal;
    this.createId = options.createId;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  list(): readonly RunSnapshot[] {
    return [...this.runs.values()].map(run => this.copy(run));
  }

  get(runId: string): RunSnapshot | undefined {
    const run = this.runs.get(runId);
    return run ? this.copy(run) : undefined;
  }

  getRedirects(runId: string): readonly RunRedirect[] {
    return (this.redirects.get(runId) ?? []).map(item => ({ ...item }));
  }

  async create(configRevision = 0): Promise<RunSnapshot> {
    const id = this.createId();
    if (typeof id !== "string" || !id.trim() || this.runs.has(id)) {
      throw new Error("Run ID generator must return a unique, non-empty ID.");
    }
    const at = this.now();
    const run = createRun(id, at, configRevision);
    await this.journal.append("run.created", { run }, at);
    this.runs.set(id, run);
    return this.copy(run);
  }

  async start(runId: string): Promise<RunSnapshot> {
    return this.serial(runId, async () => {
      await this.apply(runId, "planned");
      return this.apply(runId, "running");
    });
  }

  async pause(runId: string): Promise<RunSnapshot> {
    return this.serial(runId, () => this.apply(runId, "paused"));
  }

  async wait(runId: string, reason: string): Promise<RunSnapshot> {
    if (!reason.trim() || reason.length > 1000) throw new Error("A wait reason of at most 1000 characters is required.");
    return this.serial(runId, async () => {
      const run = this.require(runId);
      const next = transitionRun(run, "waiting", { at: this.now() });
      await this.recordTransition(run, next, "run.waiting", { reason });
      return this.copy(next);
    });
  }

  async resume(runId: string): Promise<RunSnapshot> {
    return this.serial(runId, () => this.apply(runId, "running"));
  }

  async redirect(runId: string, instruction: string): Promise<RunSnapshot> {
    if (typeof instruction !== "string" || !instruction.trim() || instruction.length > 4000) {
      throw new Error("A redirect instruction of 1–4000 characters is required.");
    }
    return this.serial(runId, async () => {
      const current = this.require(runId);
      if (!["running", "paused", "waiting"].includes(current.status)) {
        throw new Error(`Cannot redirect a run while it is ${current.status}.`);
      }
      const returnStatus: RunStatus = current.status;
      const replanning = transitionRun(current, "replanning", { at: this.now() });
      await this.recordTransition(current, replanning, "run.replanning", { instruction });
      this.runs.set(runId, replanning);
      const redirects = this.redirects.get(runId) ?? [];
      const redirect = { instruction: instruction.trim(), at: this.now() };
      await this.journal.append("run.redirected", { runId, revision: replanning.revision, ...redirect }, redirect.at);
      this.redirects.set(runId, [...redirects, redirect]);
      const resumed = transitionRun(replanning, returnStatus, { at: this.now() });
      await this.recordTransition(replanning, resumed, "run.redirect-applied", { returnStatus });
      return this.copy(resumed);
    });
  }

  async complete(runId: string, evidence: readonly RunEvidence[]): Promise<RunSnapshot> {
    if (!Array.isArray(evidence) || evidence.length === 0) {
      throw new Error("Completion requires evidence from the execution or verification layer.");
    }
    return this.serial(runId, () => this.apply(runId, "verifying", evidence).then(() => this.apply(runId, "completed")));
  }

  async fail(runId: string, reason: string): Promise<RunSnapshot> {
    if (!reason.trim() || reason.length > 2000) throw new Error("A failure reason of at most 2000 characters is required.");
    return this.serial(runId, async () => {
      const run = this.require(runId);
      const next = transitionRun(run, "failed", { at: this.now() });
      await this.recordTransition(run, next, "run.failed", { reason });
      return this.copy(next);
    });
  }

  async cancel(runId: string, reason = "Cancelled by user."): Promise<RunSnapshot> {
    if (!reason.trim() || reason.length > 1000) throw new Error("A cancellation reason of at most 1000 characters is required.");
    return this.serial(runId, async () => {
      const run = this.require(runId);
      const next = transitionRun(run, "cancelled", { at: this.now() });
      await this.recordTransition(run, next, "run.cancelled", { reason });
      return this.copy(next);
    });
  }

  private async apply(runId: string, status: RunStatus, evidence: readonly RunEvidence[] = []): Promise<RunSnapshot> {
    const current = this.require(runId);
    const next = transitionRun(current, status, { at: this.now(), evidence });
    await this.recordTransition(current, next, "run.transitioned", { from: current.status, to: status });
    return this.copy(next);
  }

  private async recordTransition(
    previous: RunSnapshot,
    next: RunSnapshot,
    eventType: string,
    details: Record<string, unknown> = {},
  ): Promise<void> {
    await this.journal.append(eventType, {
      runId: previous.id,
      previousRevision: previous.revision,
      revision: next.revision,
      from: previous.status,
      to: next.status,
      snapshot: next,
      ...details,
    }, next.updatedAt);
    this.runs.set(next.id, next);
  }

  private require(runId: string): RunSnapshot {
    const run = this.runs.get(runId);
    if (!run) throw new Error(`Unknown run: ${runId}.`);
    return run;
  }

  private copy(run: RunSnapshot): RunSnapshot {
    return { ...run, evidence: run.evidence.map(item => ({ ...item })) };
  }

  private async serial<T>(runId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(runId) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(operation);
    this.queues.set(runId, current);
    try {
      return await current as T;
    } finally {
      if (this.queues.get(runId) === current) this.queues.delete(runId);
    }
  }
}
