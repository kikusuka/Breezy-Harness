import { describe, expect, it, vi } from "vitest";
import { createAgentRunnerTools } from "./agent-runner-tools";
import type { RunnerRequest } from "./runner-gateway";

describe("agent Runner file tools", () => {
  it("routes list, read and write through the permission gateway", async () => {
    const execute = vi.fn(async (request: RunnerRequest) => ({
      id: request.id, ok: true, result: request.method === "list" ? ["src/index.ts"] : request.method === "write" ? { written: true } : "export {};",
    }));
    const tools = createAgentRunnerTools({ gateway: { execute }, createRequestId: () => "agent-op-1" });
    await expect(tools.listFiles("src")).resolves.toEqual(["src/index.ts"]);
    await expect(tools.readFile("src/index.ts")).resolves.toBe("export {};");
    await expect(tools.writeFile("src/index.ts", "export const ready = true;")).resolves.toEqual({ written: true });
    expect(execute.mock.calls.map(([request]) => [request.method, request.path])).toEqual([
      ["list", "src"], ["read", "src/index.ts"], ["write", "src/index.ts"],
    ]);
    expect(execute.mock.calls[2][0]).toMatchObject({ content: "export const ready = true;" });
  });

  it("rejects traversal and absolute paths before reaching Core", async () => {
    const execute = vi.fn();
    const tools = createAgentRunnerTools({ gateway: { execute }, createRequestId: () => "id" });
    await expect(tools.readFile("../secrets.txt")).rejects.toThrow("traversal");
    await expect(tools.writeFile("/etc/passwd", "x")).rejects.toThrow("project-relative");
    await expect(tools.listFiles("src/../private")).rejects.toThrow("traversal");
    expect(execute).not.toHaveBeenCalled();
  });

  it("rejects oversized writes before reaching Core", async () => {
    const execute = vi.fn();
    const tools = createAgentRunnerTools({ gateway: { execute }, createRequestId: () => "id" });
    await expect(tools.writeFile("src/large.txt", "x".repeat(1024 * 1024 + 1))).rejects.toThrow("1 MiB");
    expect(execute).not.toHaveBeenCalled();
  });

  it("does not expose process execution or network methods", () => {
    const tools = createAgentRunnerTools({ gateway: { execute: vi.fn() }, createRequestId: () => "id" });
    expect(Object.keys(tools).sort()).toEqual(["listFiles", "readFile", "writeFile"]);
  });

  it("surfaces Runner failures without converting them into success", async () => {
    const tools = createAgentRunnerTools({
      gateway: { execute: async request => ({ id: request.id, ok: false, error: { code: "DENIED", message: "Permission denied." } }) },
      createRequestId: () => "id",
    });
    await expect(tools.writeFile("src/index.ts", "x")).rejects.toThrow("Permission denied");
  });
});
