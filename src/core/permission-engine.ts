export type PermissionCapability =
  | "workspace.read"
  | "workspace.write"
  | "process.execute"
  | "network.request"
  | "browser.navigate"
  | "browser.interact"
  | "mcp.invoke"
  | "git.write"
  | "secrets.read";

export type PermissionEffect = "allow" | "deny" | "require-approval";
export type PermissionScope = "once" | "task" | "project" | "persistent";

export interface PermissionPolicy {
  readonly id: string;
  readonly capability: PermissionCapability | "*";
  /** Exact resource, "*" for all resources, or a prefix ending in "*". */
  readonly resource: string;
  readonly effect: PermissionEffect;
  readonly scope: PermissionScope;
  readonly requestId?: string;
  readonly taskId?: string;
  readonly projectId?: string;
  readonly expiresAt?: string;
}

export interface PermissionRequest {
  readonly id: string;
  readonly capability: PermissionCapability;
  readonly resource: string;
  readonly taskId?: string;
  readonly projectId?: string;
}

export interface PermissionDecision {
  readonly status: "allowed" | "denied" | "approval-required";
  readonly reason: string;
  readonly matchedPolicyIds: readonly string[];
}

function assertPolicy(policy: PermissionPolicy): void {
  if (!policy.id.trim()) throw new Error("Permission policy ID is required.");
  if (!policy.resource.trim()) throw new Error(`Permission policy ${policy.id} requires a resource.`);
  if (policy.scope === "once" && !policy.requestId) {
    throw new Error(`One-time policy ${policy.id} requires requestId.`);
  }
  if (policy.scope === "task" && (!policy.taskId || !policy.projectId)) {
    throw new Error(`Task-scoped policy ${policy.id} requires taskId and projectId.`);
  }
  if (policy.scope === "project" && !policy.projectId) {
    throw new Error(`Project-scoped policy ${policy.id} requires projectId.`);
  }
  if (policy.expiresAt && Number.isNaN(Date.parse(policy.expiresAt))) {
    throw new Error(`Permission policy ${policy.id} has an invalid expiry timestamp.`);
  }
}

function matchesResource(pattern: string, resource: string): boolean {
  if (pattern === "*") return true;
  if (pattern.endsWith("*")) return resource.startsWith(pattern.slice(0, -1));
  return pattern === resource;
}

function matchesScope(policy: PermissionPolicy, request: PermissionRequest): boolean {
  switch (policy.scope) {
    case "once":
      return policy.requestId === request.id;
    case "task":
      return Boolean(request.taskId && request.projectId
        && policy.taskId === request.taskId
        && policy.projectId === request.projectId);
    case "project":
      return Boolean(request.projectId && policy.projectId === request.projectId);
    case "persistent":
      return true;
  }
}

/**
 * Pure policy evaluation. It does not grant permissions itself or replace OS
 * sandboxing. The caller must evaluate this in the trusted Core/Runner path
 * immediately before the operation and persist the decision.
 */
export function evaluatePermission(
  request: PermissionRequest,
  policies: readonly PermissionPolicy[],
  now = new Date().toISOString(),
): PermissionDecision {
  if (!request.id.trim() || !request.resource.trim()) {
    throw new Error("Permission requests require an ID and resource.");
  }
  if (Number.isNaN(Date.parse(now))) throw new Error("Permission evaluation time is invalid.");

  const seen = new Set<string>();
  const matches: PermissionPolicy[] = [];

  for (const policy of policies) {
    assertPolicy(policy);
    if (seen.has(policy.id)) throw new Error(`Duplicate permission policy ID: ${policy.id}.`);
    seen.add(policy.id);

    if (policy.expiresAt && Date.parse(policy.expiresAt) <= Date.parse(now)) continue;
    if (policy.capability !== "*" && policy.capability !== request.capability) continue;
    if (!matchesResource(policy.resource, request.resource)) continue;
    if (!matchesScope(policy, request)) continue;
    matches.push(policy);
  }

  if (matches.length === 0) {
    return {
      status: "denied",
      reason: "No matching policy exists; the default is deny.",
      matchedPolicyIds: [],
    };
  }

  const matchedPolicyIds = matches.map((policy) => policy.id).sort();
  if (matches.some((policy) => policy.effect === "deny")) {
    return {
      status: "denied",
      reason: "A matching deny policy takes precedence over all grants.",
      matchedPolicyIds,
    };
  }
  if (matches.some((policy) => policy.effect === "require-approval")) {
    return {
      status: "approval-required",
      reason: "A matching policy requires explicit user approval.",
      matchedPolicyIds,
    };
  }
  return {
    status: "allowed",
    reason: "A matching allow policy grants this capability within its declared scope.",
    matchedPolicyIds,
  };
}
