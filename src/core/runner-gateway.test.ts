import { describe, expect, it, vi } from "vitest";
import { createPermissionEnforcedRunnerGateway, RunnerPermissionError, type RunnerRequest } from "./runner-gateway";
import type { PermissionPolicy } from "./permission-engine";

const request: RunnerRequest = { version: 1, id: "req-1", method: "write", path: "src/main.ts", content: "export {};" };
const allow: PermissionPolicy = {
  id: "allow-src", capability: "workspace.write", resource: "src/*", effect: "allow",
  scope: "project", projectId: "project-1",
};
function setup(overrides: { policies?: readonly PermissionPolicy[]; approval?: () => boolean | Promise<boolean>; auditFails?: boolean } = {}) {
  const transport = { request: vi.fn(async (value: RunnerRequest) => ({ id: value.id, ok: true, result: { written: true } })) };
  const journal = { append: vi.fn(async () => { if (overrides.auditFails) throw new Error("disk unavailable"); return {}; }) };
  const gateway = createPermissionEnforcedRunnerGateway({
    transport, journal, getPolicies: () => overrides.policies ?? [],
    context: { projectId: "project-1", taskId: "task-1" }, requestApproval: overrides.approval,
    now: () => "2026-12-23T00:00:00.000Z",
  });
  return { gateway, transport, journal };
}
describe("permission-enforced Runner gateway", () => {
  it("does not send an operation when no policy matches", async () => {
    const { gateway, transport, journal } = setup();
    await expect(gateway.execute(request)).rejects.toBeInstanceOf(RunnerPermissionError);
    expect(transport.request).not.toHaveBeenCalled();
    expect(journal.append).toHaveBeenCalledWith("permission.decided", expect.objectContaining({ status: "denied" }));
  });
  it("checks permission before forwarding an allowed operation", async () => {
    const { gateway, transport, journal } = setup({ policies: [allow] });
    await expect(gateway.execute(request)).resolves.toMatchObject({ id: "req-1", ok: true });
    expect(journal.append).toHaveBeenCalledWith("permission.decided", expect.objectContaining({ status: "allowed" }));
    expect(transport.request).toHaveBeenCalledTimes(1);
  });
  it("requires explicit one-operation approval", async () => {
    const approvalPolicy: PermissionPolicy = { ...allow, id: "approval", effect: "require-approval" };
    const declined = setup({ policies: [allow, approvalPolicy], approval: () => false });
    await expect(declined.gateway.execute(request)).rejects.toThrow("declined");
    expect(declined.transport.request).not.toHaveBeenCalled();
    const approved = setup({ policies: [allow, approvalPolicy], approval: () => true });
    await expect(approved.gateway.execute(request)).resolves.toMatchObject({ ok: true });
    expect(approved.transport.request).toHaveBeenCalledTimes(1);
    expect(approved.journal.append).toHaveBeenCalledWith("permission.approval-requested", expect.anything());
  });
  it("fails closed when permission audit cannot be persisted", async () => {
    const { gateway, transport } = setup({ policies: [allow], auditFails: true });
    await expect(gateway.execute(request)).rejects.toMatchObject({ code: "AUDIT_UNAVAILABLE" });
    expect(transport.request).not.toHaveBeenCalled();
  });
  it("fails closed if the approval-requested audit record cannot be persisted", async () => {
    const approvalPolicy: PermissionPolicy = { ...allow, id: "approval", effect: "require-approval" };
    const { gateway, transport } = setup({ policies: [allow, approvalPolicy], approval: () => true, auditFails: true });
    await expect(gateway.execute(request)).rejects.toMatchObject({ code: "AUDIT_UNAVAILABLE" });
    expect(transport.request).not.toHaveBeenCalled();
  });
  it("rejects a Runner response with a mismatched request ID", async () => {
    const { gateway, transport } = setup({ policies: [allow] });
    transport.request.mockResolvedValue({ id: "another-request", ok: true, result: { written: true } });
    await expect(gateway.execute(request)).rejects.toMatchObject({ code: "INVALID_RUNNER_RESPONSE" });
  });
  it("allows a non-mutating status health check without workspace permission", async () => {
    const { gateway, transport, journal } = setup();
    await expect(gateway.execute({ version: 1, id: "health-1", method: "status" })).resolves.toMatchObject({ ok: true });
    expect(journal.append).not.toHaveBeenCalled();
    expect(transport.request).toHaveBeenCalledTimes(1);
  });
});
