import type { RunnerRequest, RunnerResponse } from "./runner-gateway";

export interface AgentRunnerGateway {
  execute(request: RunnerRequest): Promise<RunnerResponse>;
}

export interface AgentRunnerToolsOptions {
  readonly gateway: AgentRunnerGateway;
  readonly createRequestId: () => string;
}

export interface AgentRunnerTools {
  listFiles(path?: string): Promise<unknown>;
  readFile(path: string): Promise<unknown>;
}

function validateRelativePath(value: string, allowDot: boolean): string {
  if (typeof value !== "string" || !value.trim() || value.length > 1024) {
    throw new Error("A non-empty project-relative path of at most 1024 characters is required.");
  }
  const path = value.trim();
  if (path.includes("\\") || path.includes("\0") || path.startsWith("/") || /^[a-zA-Z]:/.test(path)) {
    throw new Error("Agent file tools accept project-relative paths only.");
  }
  const segments = path.split("/");
  if (segments.some(segment => segment === ".." || segment === "")) {
    throw new Error("Path traversal and empty path segments are not allowed.");
  }
  if (!allowDot && (path === "." || segments.some(segment => segment === "."))) {
    throw new Error("A file path is required.");
  }
  return path;
}

async function unwrap(response: RunnerResponse): Promise<unknown> {
  if (!response.ok) {
    throw new Error(response.error?.message ?? "Runner rejected the read request.");
  }
  return response.result;
}

/**
 * The deliberately narrow first agent tool surface. It cannot write files,
 * execute commands, access the network, or invoke arbitrary Runner methods.
 * Every operation is sent through Core's permission-enforced gateway.
 */
export function createAgentRunnerTools(options: AgentRunnerToolsOptions): AgentRunnerTools {
  return Object.freeze({
    async listFiles(path = "."): Promise<unknown> {
      const safePath = validateRelativePath(path, true);
      const request: RunnerRequest = {
        version: 1, id: options.createRequestId(), method: "list", path: safePath,
      };
      return unwrap(await options.gateway.execute(request));
    },
    async readFile(path: string): Promise<unknown> {
      const safePath = validateRelativePath(path, false);
      const request: RunnerRequest = {
        version: 1, id: options.createRequestId(), method: "read", path: safePath,
      };
      return unwrap(await options.gateway.execute(request));
    },
  });
}
