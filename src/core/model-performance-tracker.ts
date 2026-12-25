import type { ModelTaskKind, ModelTaskOutcome } from "./model-adaptation";

export interface ModelOutcomeRecord extends ModelTaskOutcome {
  readonly id: string;
  readonly providerId: string;
  readonly modelId: string;
  readonly recordedAt: string;
}

interface JournalRecord {
  readonly sequence: number;
  readonly type: string;
  readonly at?: string;
  readonly payload: unknown;
}

export interface ModelOutcomeJournal {
  append(type: string, payload: unknown, at?: string): Promise<unknown>;
  snapshot(): readonly JournalRecord[];
}

export interface ModelPerformanceTracker {
  record(outcome: ModelOutcomeRecord): Promise<void>;
  getOutcomes(providerId: string, modelId: string, taskKind: ModelTaskKind): readonly ModelTaskOutcome[];
  listModels(): readonly { readonly providerId: string; readonly modelId: string; readonly sampleCount: number }[];
}

const TASK_KINDS = new Set<ModelTaskKind>(["coding", "analysis", "research", "structured"]);
const MAX_SAMPLES_PER_PROFILE = 100;

function key(providerId: string, modelId: string, taskKind: ModelTaskKind): string {
  return JSON.stringify([providerId, modelId, taskKind]);
}

function isOutcome(value: unknown): value is ModelOutcomeRecord {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<ModelOutcomeRecord>;
  return typeof item.id === "string" && item.id.trim().length > 0
    && typeof item.providerId === "string" && item.providerId.trim().length > 0
    && typeof item.modelId === "string" && item.modelId.trim().length > 0
    && typeof item.taskKind === "string" && TASK_KINDS.has(item.taskKind as ModelTaskKind)
    && typeof item.succeeded === "boolean" && typeof item.verified === "boolean"
    && typeof item.recordedAt === "string" && !Number.isNaN(Date.parse(item.recordedAt));
}

/**
 * Rebuilds task-specific model history from the hash-chained journal.
 * Only the trusted Core runtime records outcomes after checking a completed
 * mission's durable review evidence. Model self-reports are never evidence.
 */
export function createModelPerformanceTracker(journal: ModelOutcomeJournal): ModelPerformanceTracker {
  const profiles = new Map<string, ModelOutcomeRecord[]>();
  const ids = new Set<string>();

  for (const event of journal.snapshot()) {
    if (event.type !== "model.outcome.recorded") continue;
    if (!isOutcome(event.payload) || ids.has(event.payload.id)) {
      throw new Error(`Invalid or duplicate model outcome at journal sequence ${event.sequence}.`);
    }
    ids.add(event.payload.id);
    const item = Object.freeze({ ...event.payload });
    const profileKey = key(item.providerId, item.modelId, item.taskKind);
    const history = profiles.get(profileKey) ?? [];
    history.push(item);
    profiles.set(profileKey, history.slice(-MAX_SAMPLES_PER_PROFILE));
  }

  let queue: Promise<unknown> = Promise.resolve();
  return Object.freeze({
    record(outcome: ModelOutcomeRecord) {
      if (!isOutcome(outcome)) return Promise.reject(new TypeError("Model outcome record is invalid."));
      if (ids.has(outcome.id)) return Promise.reject(new Error("Model outcome ID must be unique."));
      const safe = Object.freeze({ ...outcome });
      const operation = queue.then(async () => {
        if (ids.has(safe.id)) throw new Error("Model outcome ID must be unique.");
        await journal.append("model.outcome.recorded", safe, safe.recordedAt);
        ids.add(safe.id);
        const profileKey = key(safe.providerId, safe.modelId, safe.taskKind);
        const history = profiles.get(profileKey) ?? [];
        profiles.set(profileKey, [...history, safe].slice(-MAX_SAMPLES_PER_PROFILE));
      });
      queue = operation.catch(() => undefined);
      return operation;
    },
    getOutcomes(providerId: string, modelId: string, taskKind: ModelTaskKind) {
      const history = profiles.get(key(providerId, modelId, taskKind)) ?? [];
      return Object.freeze(history.map(item => Object.freeze({
        taskKind: item.taskKind,
        succeeded: item.succeeded,
        verified: item.verified,
      })));
    },
    listModels() {
      const summaries = new Map<string, { providerId: string; modelId: string; sampleCount: number }>();
      for (const history of profiles.values()) {
        const latest = history[history.length - 1];
        if (!latest) continue;
        const modelKey = JSON.stringify([latest.providerId, latest.modelId]);
        const summary = summaries.get(modelKey) ?? {
          providerId: latest.providerId, modelId: latest.modelId, sampleCount: 0,
        };
        summary.sampleCount += history.length;
        summaries.set(modelKey, summary);
      }
      return Object.freeze([...summaries.values()].map(item => Object.freeze(item)));
    },
  });
}
