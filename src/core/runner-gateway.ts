import { evaluatePermission, type PermissionDecision, type PermissionPolicy, type PermissionRequest } from "./permission-engine";

export interface RunnerRequest {
  readonly version: 1;
  readonly id: string;
  readonly method: "status" | "list" | "read" | "write" | "run";
  readonly path?: string;
  readonly content?: string;
  readonly command?: string;
  readonly args?: readonly string[];
}
export interface RunnerResponse {
  readonly id: string | number | null;
  readonly ok: boolean;
  readonly result?: unknown;
  readonly error?: { readonly code: string; readonly message: string };
}
export interface RunnerTransport { request(request: RunnerRequest): Promise<RunnerResponse>; }
export interface PermissionAuditJournal { append(type: string, payload: unknown, at?: string): Promise<unknown>; }
export interface RunnerGatewayContext { readonly projectId: string; readonly taskId?: string; }
export interface RunnerGatewayOptions {
  readonly transport: RunnerTransport;
  readonly journal: PermissionAuditJournal;
  readonly getPolicies: () => readonly PermissionPolicy[] | Promise<readonly PermissionPolicy[]>;
  readonly context: RunnerGatewayContext;
  readonly requestApproval?: (request: PermissionRequest, decision: PermissionDecision) => boolean | Promise<boolean>;
  readonly now?: () => string;
}
export class RunnerPermissionError extends Error {
  constructor(readonly code: "PERMISSION_DENIED" | "APPROVAL_DECLINED" | "AUDIT_UNAVAILABLE" | "INVALID_RUNNER_RESPONSE", message: string) {
    super(message);
    this.name = "RunnerPermissionError";
  }
}
function permissionFor(request: RunnerRequest): Pick<PermissionRequest, "capability" | "resource"> | undefined {
  switch (request.method) {
    case "status": return undefined;
    case "list":
    case "read": return { capability: "workspace.read", resource: request.path || "." };
    case "write": return { capability: "workspace.write", resource: request.path || "" };
    case "run": return { capability: "process.execute", resource: [request.command ?? "", ...(request.args ?? [])].join(" ") };
  }
}
function assertResponse(response: RunnerResponse, id: string): void {
  if (!response || typeof response !== "object" || response.id !== id || typeof response.ok !== "boolean") {
    throw new RunnerPermissionError("INVALID_RUNNER_RESPONSE", "Runner returned a malformed or mismatched response.");
  }
  if (!response.ok && (!response.error || typeof response.error.code !== "string" || typeof response.error.message !== "string")) {
    throw new RunnerPermissionError("INVALID_RUNNER_RESPONSE", "Runner returned an invalid error response.");
  }
}
function appendAudit(options: RunnerGatewayOptions, type: string, payload: unknown): Promise<unknown> {
  return options.journal.append(type, payload).catch(() => {
    throw new RunnerPermissionError("AUDIT_UNAVAILABLE", "Permission audit could not be durably recorded; operation was not sent to Runner.");
  });
}
export function createPermissionEnforcedRunnerGateway(options: RunnerGatewayOptions) {
  return Object.freeze({
    async execute(request: RunnerRequest): Promise<RunnerResponse> {
      if (!request || request.version !== 1 || typeof request.id !== "string" || !request.id.trim()) {
        throw new Error("Runner requests require protocol version 1 and a non-empty string ID.");
      }
      const requirement = permissionFor(request);
      if (requirement) {
        const permissionRequest: PermissionRequest = {
          id: request.id,
          ...requirement,
          projectId: options.context.projectId,
          ...(options.context.taskId ? { taskId: options.context.taskId } : {}),
        };
        const policies = await options.getPolicies();
        let decision = evaluatePermission(permissionRequest, policies, options.now?.() ?? new Date().toISOString());
        if (decision.status === "approval-required") {
          await appendAudit(options, "permission.approval-requested", {
            request: permissionRequest, reason: decision.reason, matchedPolicyIds: decision.matchedPolicyIds,
          });
          const approved = await options.requestApproval?.(permissionRequest, decision) ?? false;
          decision = approved
            ? { status: "allowed", reason: "User approved this operation once.", matchedPolicyIds: decision.matchedPolicyIds }
            : { status: "denied", reason: "User declined or did not answer the approval request.", matchedPolicyIds: decision.matchedPolicyIds };
        }
        await appendAudit(options, "permission.decided", {
          request: permissionRequest, status: decision.status, reason: decision.reason,
          matchedPolicyIds: decision.matchedPolicyIds,
        });
        if (decision.status !== "allowed") {
          throw new RunnerPermissionError("PERMISSION_DENIED", decision.reason);
        }
      }
      const response = await options.transport.request(request);
      assertResponse(response, request.id);
      return response;
    },
  });
}
