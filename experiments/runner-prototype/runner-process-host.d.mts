export interface RunnerProcessHostOptions {
  workspaceRoot: string;
  runnerEntry: string;
  timeoutMs?: number;
  nodePath?: string;
  env?: Record<string, string | undefined>;
}
export class RunnerProcessHost {
  constructor(options: RunnerProcessHostOptions);
  start(): Promise<void>;
  request(request: object): Promise<{
    id: string | number | null;
    ok: boolean;
    result?: unknown;
    error?: { code: string; message: string };
  }>;
  stop(options?: { forceAfterMs?: number }): Promise<void>;
}
