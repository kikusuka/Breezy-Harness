import {
  evaluatePermission,
  type PermissionDecision,
  type PermissionPolicy,
  type PermissionRequest,
} from "./permission-engine";

export class OperationAuthorizationError extends Error {
  readonly decision: PermissionDecision;

  constructor(decision: PermissionDecision) {
    super(decision.reason);
    this.name = "OperationAuthorizationError";
    this.decision = decision;
  }
}

/**
 * Trusted-Core operation gate. The operation callback is never invoked unless
 * the current policy evaluation returns "allowed". Approval-required decisions
 * must be resolved by a separate user approval flow and re-authorized.
 *
 * This helper is not yet wired into the Runner process boundary.
 */
export async function executeAuthorizedOperation<T>(
  request: PermissionRequest,
  policies: readonly PermissionPolicy[],
  operation: () => Promise<T> | T,
  now?: string,
): Promise<{ decision: PermissionDecision; result: T }> {
  const decision = evaluatePermission(request, policies, now);
  if (decision.status !== "allowed") {
    throw new OperationAuthorizationError(decision);
  }
  const result = await operation();
  return { decision, result };
}
