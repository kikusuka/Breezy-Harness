import {
  createRun,
  transitionRun,
  type RunEvidence,
  type RunSnapshot,
  type RunStatus,
  type TransitionOptions,
} from "./run-lifecycle";

interface JournalRecord {
  readonly sequence: number;
  readonly type: string;
  readonly payload: unknown;
}

export interface RunEventJournal {
  append(type: string, payload: unknown, at?: string): Promise<JournalRecord>;
  snapshot(): readonly JournalRecord[];
  close(): Promise<void>;
}

export interface DurableRunCoordinator {
  create(id: string, options?: { at?: string; configRevision?: number }): Promise<RunSnapshot>;
  transition(id: string, nextStatus: RunStatus, options?: TransitionOptions): Promise<RunSnapshot>;
  get(id: string): RunSnapshot | undefined;
  list(): readonly RunSnapshot[];
  close(): Promise<void>;
}

function isSnapshot(value: unknown): value is RunSnapshot {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<RunSnapshot>;
  return typeof item.id === "string"
    && typeof item.status === "string"
    && Number.isSafeInteger(item.revision)
    && Number.isSafeInteger(item.configRevision)
    && typeof item.createdAt === "string"
    && typeof item.updatedAt === "string"
    && Array.isArray(item.evidence);
}

function sameSnapshot(left: RunSnapshot, right: RunSnapshot): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Coordinates run lifecycle changes with the append-only event journal.
 * Journal append + fsync completes before the in-memory snapshot is changed.
 * Reopening replays and validates lifecycle transitions from durable events.
 */
export function createDurableRunCoordinator(journal: RunEventJournal): DurableRunCoordinator {
  const runs = new Map<string, RunSnapshot>();
  let closed = false;
  let closing = false;
  let closePromise: Promise<void> | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  for (const event of journal.snapshot()) {
    if (event.type === "run.created") {
      const payload = event.payload as { snapshot?: unknown } | null;
      const snapshot = payload?.snapshot;
      if (!isSnapshot(snapshot) || snapshot.status !== "created" || snapshot.revision !== 0
        || runs.has(snapshot.id)) {
        throw new Error(`Invalid durable run creation event at journal sequence ${event.sequence}.`);
      }
      const expected = createRun(snapshot.id, snapshot.createdAt, snapshot.configRevision);
      if (!sameSnapshot(expected, snapshot)) {
        throw new Error(`Run creation snapshot mismatch at journal sequence ${event.sequence}.`);
      }
      runs.set(snapshot.id, Object.freeze({ ...snapshot, evidence: Object.freeze([...snapshot.evidence]) }));
    } else if (event.type === "run.transitioned") {
      const payload = event.payload as {
        runId?: unknown;
        nextStatus?: unknown;
        options?: TransitionOptions;
      } | null;
      if (!payload || typeof payload.runId !== "string" || typeof payload.nextStatus !== "string") {
        throw new Error(`Invalid durable run transition event at journal sequence ${event.sequence}.`);
      }
      const previous = runs.get(payload.runId);
      if (!previous) throw new Error(`Transition references unknown run at journal sequence ${event.sequence}.`);
      const next = transitionRun(previous, payload.nextStatus as RunStatus, payload.options ?? {});
      runs.set(payload.runId, Object.freeze({ ...next, evidence: Object.freeze([...next.evidence]) }));
    }
  }

  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    if (closed || closing) return Promise.reject(new Error("Run coordinator is closed."));
    const result = queue.then(operation);
    queue = result.catch(() => undefined);
    return result;
  }

  return Object.freeze({
    create(id: string, options: { at?: string; configRevision?: number } = {}) {
      return enqueue(async () => {
        if (runs.has(id)) throw new Error(`Run already exists: ${id}.`);
        const snapshot = createRun(id, options.at, options.configRevision);
        await journal.append("run.created", { snapshot }, snapshot.createdAt);
        const durable = Object.freeze({ ...snapshot, evidence: Object.freeze([...snapshot.evidence]) });
        runs.set(id, durable);
        return durable;
      });
    },

    transition(id: string, nextStatus: RunStatus, options: TransitionOptions = {}) {
      return enqueue(async () => {
        const previous = runs.get(id);
        if (!previous) throw new Error(`Unknown run: ${id}.`);
        const next = transitionRun(previous, nextStatus, options);
        await journal.append("run.transitioned", { runId: id, nextStatus, options }, next.updatedAt);
        const durable = Object.freeze({ ...next, evidence: Object.freeze([...next.evidence]) });
        runs.set(id, durable);
        return durable;
      });
    },

    get(id: string) {
      return runs.get(id);
    },

    list() {
      return Object.freeze([...runs.values()]);
    },

    close() {
      if (closePromise) return closePromise;
      closing = true;
      closePromise = (async () => {
        await queue;
        closed = true;
        await journal.close();
      })();
      return closePromise;
    },
  });
}
