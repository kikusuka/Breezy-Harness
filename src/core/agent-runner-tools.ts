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
  writeFile(path: string, content: string): Promise<unknown>;
}

const MAX_FILE_BYTES = 1024 * 1024;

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
    throw new Error(response.error?.message ?? "Runner rejected the file operation.");
  }
  return response.result;
}

/**
 * Agent file operations are deliberately narrow and always pass through
 * Core's permission gateway. Writes are never implicitly trusted: the
 * effective workspace.write policy must allow them or request explicit
 * one-operation approval. No process, network, or arbitrary Runner API is exposed.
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
    async writeFile(path: string, content: string): Promise<unknown> {
      const safePath = validateRelativePath(path, false);
      if (typeof content !== "string") throw new Error("File content must be a string.");
      if (new TextEncoder().encode(content).byteLength > MAX_FILE_BYTES) {
        throw new Error("Agent file writes are limited to 1 MiB.");
      }
      const request: RunnerRequest = {
        version: 1, id: options.createRequestId(), method: "write", path: safePath, content,
      };
      return unwrap(await options.gateway.execute(request));
    },
  });
}
