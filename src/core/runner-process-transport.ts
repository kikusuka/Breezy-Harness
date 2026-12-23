import type { RunnerRequest, RunnerResponse, RunnerTransport } from "./runner-gateway";
import type { RunnerProcessHost } from "../../experiments/runner-prototype/runner-process-host.mjs";

/**
 * Adapts the independently-correlated JSONL process host to the Core transport
 * contract. The host owns its wire request IDs; Core keeps its operation ID.
 * This adapter restores the Core ID only after the host has matched the wire
 * response to the corresponding pending request.
 */
export function createRunnerProcessTransport(host: Pick<RunnerProcessHost, "request">): RunnerTransport {
  return Object.freeze({
    async request(request: RunnerRequest): Promise<RunnerResponse> {
      const response = await host.request(request);
      if (!response || typeof response !== "object" || typeof response.ok !== "boolean") {
        throw new Error("Runner process returned a malformed response.");
      }
      return {
        ...response,
        id: request.id,
      };
    },
  });
}
