export type MissionTeamContextMode = "isolated" | "shared";
export type MissionTeamExecutionMode = "sequential" | "parallel";

export interface MissionTeamTask {
  readonly id: string;
  readonly title: string;
  readonly objective: string;
}

export interface MissionTeamWorkerInput {
  readonly task: MissionTeamTask;
  /** Isolated workers receive an empty array; shared workers receive the lead's approved context. */
  readonly context: readonly string[];
  readonly signal: AbortSignal;
}

export interface MissionTeamOptions {
  readonly tasks: readonly MissionTeamTask[];
  readonly contextMode: MissionTeamContextMode;
  readonly executionMode: MissionTeamExecutionMode;
  readonly maxParallelWorkers?: number;
  readonly sharedContext?: readonly string[];
  readonly signal: AbortSignal;
  readonly waitIfPaused?: () => Promise<void>;
  readonly runWorker: (input: MissionTeamWorkerInput) => Promise<string>;
  readonly record?: (event: {
    readonly type: "mission.worker.started" | "mission.worker.completed" | "mission.worker.failed";
    readonly taskId: string;
    readonly summary?: string;
    readonly error?: string;
  }) => Promise<unknown>;
}

export interface MissionTeamResult {
  readonly taskId: string;
  readonly summary: string;
}

function validateTasks(tasks: readonly MissionTeamTask[]): void {
  if (!Array.isArray(tasks) || tasks.length < 1 || tasks.length > 8) {
    throw new Error("A mission team must contain between one and eight tasks.");
  }
  const ids = new Set<string>();
  for (const task of tasks) {
    if (!task || typeof task.id !== "string" || !task.id.trim() || task.id.length > 128
      || typeof task.title !== "string" || !task.title.trim() || task.title.length > 240
      || typeof task.objective !== "string" || !task.objective.trim() || task.objective.length > 4_000) {
      throw new Error("Every worker task requires a valid ID, title, and objective.");
    }
    if (ids.has(task.id)) throw new Error("Worker task IDs must be unique.");
    ids.add(task.id);
  }
}

/**
 * Runs bounded, independent worker tasks. The scheduler never dispatches work
 * after cancellation, preserves task order in its result, and records each
 * worker lifecycle before returning control to the lead agent.
 */
export async function runMissionTeam(options: MissionTeamOptions): Promise<readonly MissionTeamResult[]> {
  validateTasks(options.tasks);
  if (options.contextMode !== "isolated" && options.contextMode !== "shared") {
    throw new Error("Unsupported mission team context mode.");
  }
  if (options.executionMode !== "sequential" && options.executionMode !== "parallel") {
    throw new Error("Unsupported mission team execution mode.");
  }
  const maxParallel = options.executionMode === "sequential"
    ? 1
    : options.maxParallelWorkers ?? 3;
  if (!Number.isSafeInteger(maxParallel) || maxParallel < 1 || maxParallel > 8) {
    throw new Error("maxParallelWorkers must be between one and eight.");
  }
  const context = options.contextMode === "shared"
    ? Object.freeze([...(options.sharedContext ?? [])])
    : Object.freeze([] as string[]);
  const results = new Array<MissionTeamResult>(options.tasks.length);
  const teamController = new AbortController();
  const abortTeam = () => teamController.abort(options.signal.reason);
  options.signal.addEventListener("abort", abortTeam, { once: true });
  if (options.signal.aborted) abortTeam();
  let nextIndex = 0;
  let firstError: unknown;

  const worker = async (): Promise<void> => {
    while (true) {
      if (teamController.signal.aborted) throw new Error("Mission team execution was cancelled.");
      if (firstError !== undefined) return;
      await options.waitIfPaused?.();
      if (teamController.signal.aborted) throw new Error("Mission team execution was cancelled.");
      const index = nextIndex++;
      if (index >= options.tasks.length) return;
      const task = options.tasks[index];
      try {
        await options.record?.({ type: "mission.worker.started", taskId: task.id });
        const summary = await options.runWorker({
          task,
          context,
          signal: teamController.signal,
        });
        if (typeof summary !== "string" || !summary.trim()) {
          throw new Error("A worker returned an empty result.");
        }
        results[index] = Object.freeze({ taskId: task.id, summary });
        await options.record?.({ type: "mission.worker.completed", taskId: task.id, summary });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Worker failed.";
        firstError ??= error;
        teamController.abort(error);
        await options.record?.({ type: "mission.worker.failed", taskId: task.id, error: message });
        throw error;
      }
    }
  };

  try {
    const workerCount = Math.min(maxParallel, options.tasks.length);
    const settled = await Promise.allSettled(Array.from({ length: workerCount }, () => worker()));
    const rejected = settled.find(item => item.status === "rejected");
    if (options.signal.aborted) throw new Error("Mission team execution was cancelled.");
    if (firstError !== undefined) throw firstError;
    if (rejected?.status === "rejected") throw rejected.reason;
    return Object.freeze(results);
  } finally {
    options.signal.removeEventListener("abort", abortTeam);
  }
}
