import { describe, expect, it, vi } from "vitest";
import { createTheiaMissionModelAdapter, type TheiaLanguageModel } from "./theia-mission-model-adapter";

function model(request: TheiaLanguageModel["request"]): TheiaLanguageModel {
  return { id: "provider/model-a", vendor: "provider", status: { status: "ready" }, request };
}

function cancellation() {
  return { token: {}, cancel: vi.fn(), dispose: vi.fn() };
}

describe("createTheiaMissionModelAdapter", () => {
  it("uses the exact selected Theia model and returns a structured final turn", async () => {
    const request = vi.fn(async (_input: Parameters<TheiaLanguageModel["request"]>[0]) => ({ text: JSON.stringify({ kind: "final", summary: "Inspected the project." }) }));
    const adapter = createTheiaMissionModelAdapter({
      model: model(request),
      sessionId: "session-1",
      createCancellationSource: cancellation,
      createRequestId: () => "request-1",
    });
    const turn = await adapter.next({
      mission: { id: "mission-1", title: "Inspect", objective: "Inspect the project." },
      history: [{ role: "user", content: "Inspect the project." }],
      signal: new AbortController().signal,
    });
    expect(turn).toEqual({ kind: "final", summary: "Inspected the project." });
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][0]).toMatchObject({
      sessionId: "session-1", requestId: "request-1", agentId: "Breezy",
    });
    expect(request.mock.calls[0][0]).not.toHaveProperty("tools");
  });

  it("rejects unsupported tool proposals before Core can dispatch them", async () => {
    const request = vi.fn(async () => ({ text: JSON.stringify({
      kind: "tool_calls",
      calls: [{ id: "call-1", name: "shell_escape", arguments: { command: "whoami" } }],
    }) }));
    const adapter = createTheiaMissionModelAdapter({
      model: model(request), sessionId: "session-2", createCancellationSource: cancellation,
    });
    await expect(adapter.next({
      mission: { id: "mission-2", title: "Run command", objective: "Run a command." },
      history: [], signal: new AbortController().signal,
    })).rejects.toThrow(/unsupported Breezy tool/);
  });

  it("rejects a non-ready selected model instead of silently substituting another provider", () => {
    const unavailable = { ...model(vi.fn()), status: { status: "unavailable" as const } };
    expect(() => createTheiaMissionModelAdapter({
      model: unavailable, sessionId: "session-3", createCancellationSource: cancellation,
    })).toThrow(/not ready/);
  });
});
