export type ModelTaskKind = "coding" | "analysis" | "research" | "structured";
export type TaskComplexity = "low" | "medium" | "high";
export type AdaptationConfidence = "insufficient" | "emerging" | "established";

export interface ModelDescriptor {
  readonly providerId: string;
  readonly modelId: string;
  /** Only populate when the provider explicitly reports this value. */
  readonly contextWindowTokens?: number;
  /** Only populate when the provider explicitly reports this value. */
  readonly maxOutputTokens?: number;
  readonly capabilities?: readonly ("tools" | "json" | "vision" | "reasoning")[];
}

export interface ModelTaskOutcome {
  readonly taskKind: ModelTaskKind;
  readonly succeeded: boolean;
  /** True only when the result passed an independent, task-appropriate check. */
  readonly verified: boolean;
}

export interface AdaptationInput {
  readonly model: ModelDescriptor;
  readonly taskKind: ModelTaskKind;
  readonly complexity: TaskComplexity;
  readonly outcomes?: readonly ModelTaskOutcome[];
  readonly requestedToolUse?: boolean;
}

export interface ModelReliability {
  readonly sampleCount: number;
  readonly verifiedSuccessRate: number;
  readonly confidence: AdaptationConfidence;
}

export interface ModelAdaptation {
  readonly providerId: string;
  readonly modelId: string;
  readonly taskKind: ModelTaskKind;
  readonly reliability: ModelReliability;
  readonly decomposition: "minimal" | "recommended" | "required";
  readonly maxPlanningSteps: number;
  readonly contextBudgetTokens?: number;
  readonly maxOutputTokens?: number;
  readonly toolStrategy: "none" | "single-step" | "bounded";
  readonly maxConcurrentToolCalls: number;
  readonly verification: "standard" | "independent";
  readonly escalationAfterFailures: number;
  /** Model adaptation never grants permissions or changes approval requirements. */
  readonly permissionsMayBeRelaxed: false;
}

const MIN_ESTABLISHED_SAMPLES = 8;
const MIN_EMERGING_SAMPLES = 3;

function assertPositiveSafeInteger(value: number | undefined, field: string): void {
  if (value !== undefined && (!Number.isSafeInteger(value) || value < 1)) {
    throw new TypeError(`${field} must be a positive safe integer when supplied.`);
  }
}

function validateModel(model: ModelDescriptor): void {
  if (!model.providerId.trim() || !model.modelId.trim()) {
    throw new TypeError("A model provider ID and model ID are required.");
  }
  assertPositiveSafeInteger(model.contextWindowTokens, "contextWindowTokens");
  assertPositiveSafeInteger(model.maxOutputTokens, "maxOutputTokens");
  if (model.contextWindowTokens !== undefined && model.maxOutputTokens !== undefined
    && model.maxOutputTokens > model.contextWindowTokens) {
    throw new TypeError("maxOutputTokens cannot exceed contextWindowTokens.");
  }
  if (model.capabilities && new Set(model.capabilities).size !== model.capabilities.length) {
    throw new TypeError("Model capabilities must not contain duplicates.");
  }
}

function reliabilityFor(outcomes: readonly ModelTaskOutcome[]): ModelReliability {
  const sampleCount = outcomes.length;
  const verifiedSuccesses = outcomes.filter(item => item.succeeded && item.verified).length;
  // Laplace smoothing avoids treating a tiny sample as certainty or total failure.
  const verifiedSuccessRate = (verifiedSuccesses + 1) / (sampleCount + 2);
  const confidence: AdaptationConfidence = sampleCount >= MIN_ESTABLISHED_SAMPLES
    ? "established"
    : sampleCount >= MIN_EMERGING_SAMPLES ? "emerging" : "insufficient";
  return Object.freeze({ sampleCount, verifiedSuccessRate, confidence });
}

/**
 * Derive a task-specific workflow from declared provider metadata and observed,
 * independently verified outcomes. Model names and parameter counts are never
 * used as proxies for capability.
 */
export function deriveModelAdaptation(input: AdaptationInput): ModelAdaptation {
  validateModel(input.model);
  const relevantOutcomes = (input.outcomes ?? []).filter(outcome => outcome.taskKind === input.taskKind);
  const reliability = reliabilityFor(relevantOutcomes);
  const highReliability = reliability.confidence === "established"
    && reliability.verifiedSuccessRate >= 0.85;
  const lowReliability = reliability.confidence === "established"
    && reliability.verifiedSuccessRate < 0.65;

  const decomposition = input.complexity === "high" || reliability.confidence === "insufficient" || lowReliability
    ? "required"
    : input.complexity === "medium" || !highReliability ? "recommended" : "minimal";
  const maxPlanningSteps = decomposition === "required" ? 12 : decomposition === "recommended" ? 8 : 4;
  const supportsTools = input.model.capabilities?.includes("tools") ?? false;
  const toolStrategy = !input.requestedToolUse || !supportsTools
    ? "none"
    : reliability.confidence === "insufficient" || lowReliability ? "single-step" : "bounded";
  const maxConcurrentToolCalls = toolStrategy === "bounded" && highReliability ? 2 : toolStrategy === "none" ? 0 : 1;
  const verification = reliability.confidence === "established" && highReliability && input.complexity === "low"
    ? "standard" : "independent";
  const escalationAfterFailures = reliability.confidence === "insufficient" || lowReliability ? 1
    : reliability.confidence === "emerging" ? 2 : 3;

  return Object.freeze({
    providerId: input.model.providerId,
    modelId: input.model.modelId,
    taskKind: input.taskKind,
    reliability,
    decomposition,
    maxPlanningSteps,
    ...(input.model.contextWindowTokens !== undefined
      ? { contextBudgetTokens: Math.floor(input.model.contextWindowTokens * 0.6) } : {}),
    ...(input.model.maxOutputTokens !== undefined ? { maxOutputTokens: input.model.maxOutputTokens } : {}),
    toolStrategy,
    maxConcurrentToolCalls,
    verification,
    escalationAfterFailures,
    permissionsMayBeRelaxed: false,
  });
}

/** Render policy as explicit operating instructions for a model-facing adapter. */
export function formatAdaptationInstructions(adaptation: ModelAdaptation): string {
  const lines = [
    `Task profile: ${adaptation.taskKind}; decomposition: ${adaptation.decomposition}.`,
    `Plan at most ${adaptation.maxPlanningSteps} steps and keep each step independently checkable.`,
    adaptation.toolStrategy === "none"
      ? "Do not call tools; explain which capability is unavailable."
      : `Use tools with a ${adaptation.toolStrategy} strategy; no more than ${adaptation.maxConcurrentToolCalls} concurrent call(s).`,
    adaptation.verification === "independent"
      ? "Independently verify important results before reporting completion."
      : "Verify the result with an appropriate check before reporting completion.",
    `If a step fails, reassess and escalate after ${adaptation.escalationAfterFailures} failed attempt(s).`,
    "Never infer permission from model capability. Core approval and denial decisions are authoritative and cannot be bypassed.",
  ];
  if (adaptation.contextBudgetTokens !== undefined) {
    lines.push(`Target no more than ${adaptation.contextBudgetTokens} context tokens for this task.`);
  }
  if (adaptation.maxOutputTokens !== undefined) {
    lines.push(`Respect the provider-declared output limit of ${adaptation.maxOutputTokens} tokens.`);
  }
  return lines.join("\n");
}
