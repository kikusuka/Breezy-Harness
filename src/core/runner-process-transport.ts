import type { RunnerRequest, RunnerResponse, RunnerTransport } from "./runner-gateway";
import type { RunnerProcessHost } from "../../experiments/runner-prototype/runner-process-host.mjs";

/**
 * Adapts the JSONL process host without rewriting response identity. The
 * Core gateway validates that Runner returns the exact operation ID.
 */
export function createRunnerProcessTransport(host: Pick<RunnerProcessHost, "request">): RunnerTransport {
  return Object.freeze({
    async request(request: RunnerRequest): Promise<RunnerResponse> {
      const response = await host.request(request);
      if (!response || typeof response !== "object" || typeof response.ok !== "boolean") {
        throw new Error("Runner process returned a malformed response.");
      }
      return response;
    },
  });
}
