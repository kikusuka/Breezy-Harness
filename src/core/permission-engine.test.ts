import { describe, expect, it } from "vitest";
import { evaluatePermission, type PermissionPolicy, type PermissionRequest } from "./permission-engine";

const request: PermissionRequest = {
  id: "request-1",
  capability: "workspace.write",
  resource: "src/App.tsx",
  taskId: "task-1",
  projectId: "project-1",
};

const policy = (overrides: Partial<PermissionPolicy> = {}): PermissionPolicy => ({
  id: "policy-1",
  capability: "workspace.write",
  resource: "src/*",
  effect: "allow",
  scope: "project",
  projectId: "project-1",
  ...overrides,
});

describe("permission policy evaluation", () => {
  it("defaults to deny when no policy matches", () => {
    expect(evaluatePermission(request, [])).toMatchObject({
      status: "denied",
      matchedPolicyIds: [],
    });
  });

  it("allows an action inside a matching project policy", () => {
    expect(evaluatePermission(request, [policy()])).toMatchObject({
      status: "allowed",
      matchedPolicyIds: ["policy-1"],
    });
  });

  it("does not apply a project policy to another project", () => {
    expect(evaluatePermission({ ...request, projectId: "other-project" }, [policy()]).status).toBe("denied");
  });

  it("does not apply a task policy to another task", () => {
    const taskPolicy = policy({ scope: "task", taskId: "task-1" });
    expect(evaluatePermission({ ...request, taskId: "task-2" }, [taskPolicy]).status).toBe("denied");
  });

  it("limits one-time approval to its exact request ID", () => {
    const once = policy({ scope: "once", requestId: "request-1" });
    expect(evaluatePermission(request, [once]).status).toBe("allowed");
    expect(evaluatePermission({ ...request, id: "request-2" }, [once]).status).toBe("denied");
  });

  it("requires approval when a matching policy says so", () => {
    expect(evaluatePermission(request, [policy({ effect: "require-approval" })]).status).toBe("approval-required");
  });

  it("makes deny override an allow regardless of policy order", () => {
    const allow = policy({ id: "allow" });
    const deny = policy({ id: "deny", effect: "deny" });
    expect(evaluatePermission(request, [allow, deny]).status).toBe("denied");
    expect(evaluatePermission(request, [deny, allow]).status).toBe("denied");
  });

  it("makes approval requirement override a broad allow", () => {
    const allow = policy({ id: "allow", resource: "*" });
    const approval = policy({ id: "approval", effect: "require-approval", resource: "src/App.tsx" });
    expect(evaluatePermission(request, [allow, approval]).status).toBe("approval-required");
  });

  it("ignores expired policies", () => {
    const expired = policy({ expiresAt: "2026-12-21T00:00:00.000Z" });
    expect(evaluatePermission(request, [expired], "2026-12-22T00:00:00.000Z").status).toBe("denied");
  });

  it("rejects malformed scoped policies instead of failing open", () => {
    expect(() => evaluatePermission(request, [policy({ scope: "task", taskId: undefined })])).toThrow("requires taskId and projectId");
    expect(() => evaluatePermission(request, [policy({ expiresAt: "not-a-date" })])).toThrow("invalid expiry");
  });

  it("rejects duplicate policy IDs", () => {
    expect(() => evaluatePermission(request, [policy(), policy()])).toThrow("Duplicate permission policy ID");
  });

  it("rejects unknown effects and capabilities from untrusted policy data", () => {
    expect(() => evaluatePermission(request, [policy({ effect: "maybe" as PermissionPolicy["effect"] })])).toThrow("unknown effect");
    expect(() => evaluatePermission(request, [policy({ capability: "shell.root" as PermissionPolicy["capability"] })])).toThrow("unknown capability");
  });

  it("supports exact capability and resource wildcard matching", () => {
    const broad = policy({ capability: "*", resource: "src/*" });
    expect(evaluatePermission(request, [broad]).status).toBe("allowed");
    expect(evaluatePermission({ ...request, resource: "secrets/token.txt" }, [broad]).status).toBe("denied");
  });
});
