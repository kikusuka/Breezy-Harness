import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { RunnerProcessHost } from "../../experiments/runner-prototype/runner-process-host.mjs";
import { createPermissionEnforcedRunnerGateway } from "./runner-gateway";
import { createRunnerProcessTransport } from "./runner-process-transport";
import type { PermissionPolicy } from "./permission-engine";

const runnerEntry = fileURLToPath(new URL("../../experiments/runner-prototype/runner.mjs", import.meta.url));
const hosts: RunnerProcessHost[] = [];
const workspaces: string[] = [];

afterEach(async () => {
  await Promise.all(hosts.splice(0).map(host => host.stop()));
  await Promise.all(workspaces.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

async function fixture() {
  const workspaceRoot = await mkdtemp(path.join(tmpdir(), "breezy-runner-core-"));
  workspaces.push(workspaceRoot);
  await writeFile(path.join(workspaceRoot, "hello.txt"), "hello from Runner", "utf8");
  const host = new RunnerProcessHost({ workspaceRoot, runnerEntry, timeoutMs: 5000 });
  hosts.push(host);
  const transport = createRunnerProcessTransport(host);
  const audit: string[] = [];
  const journal = { append: async (type: string) => { audit.push(type); return {}; } };
  const policy: PermissionPolicy = {
    id: "project-read", capability: "workspace.read", resource: "*", effect: "allow",
    scope: "project", projectId: "project-1",
  };
  const gateway = createPermissionEnforcedRunnerGateway({
    transport, journal, getPolicies: () => [policy],
    context: { projectId: "project-1" },
    now: () => "2026-12-23T00:00:00.000Z",
  });
  return { gateway, audit, host, workspaceRoot };
}

describe("Core to isolated Runner process transport", () => {
  it("forwards a permission-approved read to the real child process and preserves the Core operation ID", async () => {
    const { gateway, audit } = await fixture();
    await expect(gateway.execute({
      version: 1, id: "core-operation-42", method: "read", path: "hello.txt",
    })).resolves.toMatchObject({
      id: "core-operation-42", ok: true, result: { content: "hello from Runner" },
    });
    expect(audit).toEqual(["permission.decided"]);
  });

  it("records a denial and never dispatches an operation without a matching grant", async () => {
    const { gateway, audit } = await fixture();
    await expect(gateway.execute({
      version: 1, id: "core-operation-denied", method: "write", path: "hello.txt", content: "no",
    })).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    expect(audit).toEqual(["permission.decided"]);
    await expect(readFile(path.join(workspaces[0], "hello.txt"), "utf8")).resolves.toBe("hello from Runner");
  });
});

  it("preserves Runner response IDs instead of masking a protocol mismatch", async () => {
    const transport = createRunnerProcessTransport({
      request: async () => ({ id: "runner-returned-a-different-id", ok: true, result: {} }),
    });
    await expect(transport.request({
      version: 1, id: "core-operation-expected", method: "status",
    })).resolves.toMatchObject({ id: "runner-returned-a-different-id" });
    const gateway = createPermissionEnforcedRunnerGateway({
      transport,
      journal: { append: async () => ({}) },
      getPolicies: () => [],
      context: { projectId: "project-1" },
    });
    await expect(gateway.execute({
      version: 1, id: "core-operation-expected", method: "status",
    })).rejects.toMatchObject({ code: "INVALID_RUNNER_RESPONSE" });
  });

