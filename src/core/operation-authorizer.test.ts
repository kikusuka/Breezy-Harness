import { describe, expect, it, vi } from "vitest";
import {
  executeAuthorizedOperation,
  OperationAuthorizationError,
} from "./operation-authorizer";
import type { PermissionPolicy, PermissionRequest } from "./permission-engine";

const request: PermissionRequest = {
  id: "op-1",
  capability: "workspace.write",
  resource: "src/main.ts",
  taskId: "task-1",
  projectId: "project-1",
};

const allow: PermissionPolicy = {
  id: "allow-src",
  capability: "workspace.write",
  resource: "src/*",
  effect: "allow",
  scope: "project",
  projectId: "project-1",
};

describe("authorized operation gate", () => {
  it("runs an operation only after a matching allow decision", async () => {
    const operation = vi.fn(async () => "written");
    const result = await executeAuthorizedOperation(request, [allow], operation, "2026-12-22T00:00:00.000Z");
    expect(result.result).toBe("written");
    expect(result.decision.status).toBe("allowed");
    expect(operation).toHaveBeenCalledOnce();
  });

  it("never invokes the operation when policy defaults to deny", async () => {
    const operation = vi.fn();
    await expect(executeAuthorizedOperation(request, [], operation))
      .rejects.toMatchObject({ decision: { status: "denied" } });
    expect(operation).not.toHaveBeenCalled();
  });

  it("never invokes the operation while approval is pending", async () => {
    const operation = vi.fn();
    const approval = { ...allow, effect: "require-approval" as const };
    await expect(executeAuthorizedOperation(request, [approval], operation))
      .rejects.toBeInstanceOf(OperationAuthorizationError);
    expect(operation).not.toHaveBeenCalled();
  });

  it("does not run when a deny policy overrides an allow", async () => {
    const operation = vi.fn();
    const deny = { ...allow, id: "deny-src", effect: "deny" as const };
    await expect(executeAuthorizedOperation(request, [allow, deny], operation))
      .rejects.toMatchObject({ decision: { status: "denied" } });
    expect(operation).not.toHaveBeenCalled();
  });

  it("propagates operation errors after authorization", async () => {
    const operation = vi.fn(() => { throw new Error("write failed"); });
    await expect(executeAuthorizedOperation(request, [allow], operation))
      .rejects.toThrow("write failed");
    expect(operation).toHaveBeenCalledOnce();
  });
});
