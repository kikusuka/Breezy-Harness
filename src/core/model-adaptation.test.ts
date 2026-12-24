import { describe, expect, it } from "vitest";
import {
  deriveModelAdaptation,
  formatAdaptationInstructions,
  type ModelTaskOutcome,
} from "./model-adaptation";

const model = {
  providerId: "local",
  modelId: "opaque-model-id",
  contextWindowTokens: 32_000,
  maxOutputTokens: 4_000,
  capabilities: ["tools", "json"] as const,
};

const strongHistory: ModelTaskOutcome[] = Array.from({ length: 10 }, () => ({
  taskKind: "coding" as const,
  succeeded: true,
  verified: true,
}));

describe("model-adaptive harness policy", () => {
  it("does not infer capability from model names or model size", () => {
    const adaptation = deriveModelAdaptation({
      model: { providerId: "provider", modelId: "tiny-parameter-count-unknown" },
      taskKind: "analysis",
      complexity: "medium",
    });
    expect(adaptation.reliability).toMatchObject({ sampleCount: 0, confidence: "insufficient" });
    expect(adaptation.decomposition).toBe("required");
    expect(adaptation.contextBudgetTokens).toBeUndefined();
    expect(adaptation.toolStrategy).toBe("none");
  });

  it("uses task-specific observed reliability rather than other task results", () => {
    const adaptation = deriveModelAdaptation({
      model,
      taskKind: "analysis",
      complexity: "low",
      outcomes: strongHistory,
      requestedToolUse: true,
    });
    expect(adaptation.reliability.sampleCount).toBe(0);
    expect(adaptation.decomposition).toBe("required");
    expect(adaptation.verification).toBe("independent");
  });

  it("allows a proven model to use a lighter workflow on a matching simple task", () => {
    const adaptation = deriveModelAdaptation({
      model,
      taskKind: "coding",
      complexity: "low",
      outcomes: strongHistory,
      requestedToolUse: true,
    });
    expect(adaptation).toMatchObject({
      decomposition: "minimal",
      maxPlanningSteps: 4,
      contextBudgetTokens: 19_200,
      maxOutputTokens: 4_000,
      toolStrategy: "bounded",
      maxConcurrentToolCalls: 2,
      verification: "standard",
      permissionsMayBeRelaxed: false,
    });
  });

  it("decomposes complex tasks even when the model has a strong track record", () => {
    const adaptation = deriveModelAdaptation({
      model,
      taskKind: "coding",
      complexity: "high",
      outcomes: strongHistory,
      requestedToolUse: true,
    });
    expect(adaptation.decomposition).toBe("required");
    expect(adaptation.verification).toBe("independent");
  });

  it("keeps tool use bounded when there is little verified evidence", () => {
    const adaptation = deriveModelAdaptation({
      model,
      taskKind: "coding",
      complexity: "medium",
      outcomes: [{ taskKind: "coding", succeeded: true, verified: false }],
      requestedToolUse: true,
    });
    expect(adaptation.toolStrategy).toBe("single-step");
    expect(adaptation.maxConcurrentToolCalls).toBe(1);
    expect(adaptation.escalationAfterFailures).toBe(1);
  });

  it("does not enable tools when the provider has not declared tool support", () => {
    const adaptation = deriveModelAdaptation({
      model: { providerId: "p", modelId: "m", capabilities: [] },
      taskKind: "research",
      complexity: "low",
      outcomes: strongHistory.map(item => ({ ...item, taskKind: "research" })),
      requestedToolUse: true,
    });
    expect(adaptation.toolStrategy).toBe("none");
    expect(adaptation.maxConcurrentToolCalls).toBe(0);
  });

  it("always keeps Core permissions authoritative in generated instructions", () => {
    const adaptation = deriveModelAdaptation({
      model,
      taskKind: "coding",
      complexity: "low",
      outcomes: strongHistory,
      requestedToolUse: true,
    });
    const instructions = formatAdaptationInstructions(adaptation);
    expect(instructions).toContain("Core approval and denial decisions are authoritative");
    expect(instructions).toContain("Independently verify");
  });

  it("rejects impossible or malformed provider metadata", () => {
    expect(() => deriveModelAdaptation({
      model: { providerId: "p", modelId: "m", contextWindowTokens: 0 },
      taskKind: "coding",
      complexity: "low",
    })).toThrow("positive safe integer");
    expect(() => deriveModelAdaptation({
      model: { providerId: "p", modelId: "m", contextWindowTokens: 100, maxOutputTokens: 101 },
      taskKind: "coding",
      complexity: "low",
    })).toThrow("cannot exceed");
  });
});
