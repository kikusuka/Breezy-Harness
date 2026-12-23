import { describe, expect, it, vi } from "vitest";
import { createAgentRunnerTools } from "./agent-runner-tools";
import type { RunnerRequest } from "./runner-gateway";

describe("agent Runner read tools", () => {
  it("routes list and read through the permission gateway", async () => {
    const execute = vi.fn(async (request: RunnerRequest) => ({
      id: request.id, ok: true, result: request.method === "list" ? ["src/index.ts"] : "export {};",
    }));
    const tools = createAgentRunnerTools({ gateway: { execute }, createRequestId: () => "agent-op-1" });
    await expect(tools.listFiles("src")).resolves.toEqual(["src/index.ts"]);
    await expect(tools.readFile("src/index.ts")).resolves.toBe("export {};");
    expect(execute.mock.calls.map(([request]) => [request.method, request.path])).toEqual([
      ["list", "src"], ["read", "src/index.ts"],
    ]);
  });

  it("rejects traversal and absolute paths before reaching Core", async () => {
    const execute = vi.fn();
    const tools = createAgentRunnerTools({ gateway: { execute }, createRequestId: () => "id" });
    await expect(tools.readFile("../secrets.txt")).rejects.toThrow("traversal");
    await expect(tools.readFile("/etc/passwd")).rejects.toThrow("project-relative");
    await expect(tools.listFiles("src/../private")).rejects.toThrow("traversal");
    expect(execute).not.toHaveBeenCalled();
  });

  it("does not expose write or process execution methods", () => {
    const tools = createAgentRunnerTools({ gateway: { execute: vi.fn() }, createRequestId: () => "id" });
    expect(Object.keys(tools).sort()).toEqual(["listFiles", "readFile"]);
  });

  it("surfaces Runner failures without converting them into success", async () => {
    const tools = createAgentRunnerTools({
      gateway: { execute: async request => ({ id: request.id, ok: false, error: { code: "DENIED", message: "Permission denied." } }) },
      createRequestId: () => "id",
    });
    await expect(tools.readFile("src/index.ts")).rejects.toThrow("Permission denied");
  });
});
