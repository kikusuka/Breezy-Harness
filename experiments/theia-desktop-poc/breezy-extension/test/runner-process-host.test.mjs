import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { RunnerProcessHost } from "../runner-process-host.mjs";

describe("RunnerProcessHost", () => {
  let temp, workspace, host;
  beforeEach(async () => {
    temp = await mkdtemp(path.join(os.tmpdir(), "breezy-runner-host-"));
    workspace = path.join(temp, "project");
    await mkdir(workspace);
    host = new RunnerProcessHost({ workspaceRoot: workspace, runnerEntry: path.resolve("../../runner-prototype/runner.mjs") });
  });
  afterEach(async () => { await host?.stop(); await rm(temp, { recursive: true, force: true }); });

  it("starts an independent Runner and reports readiness", async () => {
    const response = await host.request({ method: "status" });
    expect(response).toMatchObject({ ok: true, result: { protocolVersion: 1, state: "ready" } });
    expect(response.id).toBeTruthy();
    expect(host.child.pid).toBeTruthy();
  });
  it("correlates concurrent requests by ID", async () => {
    const [status, listing] = await Promise.all([host.request({ method: "status" }), host.request({ method: "list" })]);
    expect(status.ok).toBe(true); expect(listing.ok).toBe(true); expect(status.id).not.toBe(listing.id);
  });
  it("performs real workspace reads and writes across the process boundary", async () => {
    const written = await host.request({ method: "write", path: "note.txt", content: "from runner" });
    expect(written.ok).toBe(true);
    expect(await readFile(path.join(workspace, "note.txt"), "utf8")).toBe("from runner");
    expect((await host.request({ method: "read", path: "note.txt" })).result.content).toBe("from runner");
  });
  it("keeps the host alive after a rejected Runner operation", async () => {
    const denied = await host.request({ method: "run", command: "node", args: ["-e", "process.exit(0)"] });
    expect(denied).toMatchObject({ ok: false, error: { code: "COMMAND_NOT_ALLOWED" } });
    expect((await host.request({ method: "status" })).ok).toBe(true);
  });
  it("rejects requests after shutdown", async () => {
    await host.request({ method: "status" }); await host.stop();
    await expect(host.request({ method: "status" })).rejects.toThrow("closed");
  });
});
