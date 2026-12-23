import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { RunnerProcessHost } from "../../../runner-prototype/runner-process-host.mjs";

let temp, workspace, host;
before(async () => {
  temp = await mkdtemp(path.join(os.tmpdir(), "breezy-runner-host-"));
  workspace = path.join(temp, "project");
  await mkdir(workspace);
  host = new RunnerProcessHost({ workspaceRoot: workspace, runnerEntry: path.resolve("../../runner-prototype/runner.mjs") });
});
after(async () => { await host?.stop(); await rm(temp, { recursive: true, force: true }); });

test("starts an independent Runner and reports readiness", async () => {
  const response = await host.request({ method: "status" });
  assert.deepEqual(response.result, { protocolVersion: 1, state: "ready" });
  assert.equal(response.ok, true);
  assert.ok(response.id);
  assert.ok(host.child.pid);
});
test("correlates concurrent requests by ID", async () => {
  const [status, listing] = await Promise.all([host.request({ method: "status" }), host.request({ method: "list" })]);
  assert.equal(status.ok, true); assert.equal(listing.ok, true); assert.notEqual(status.id, listing.id);
});
test("performs real workspace reads and writes across the process boundary", async () => {
  const written = await host.request({ method: "write", path: "note.txt", content: "from runner" });
  assert.equal(written.ok, true);
  assert.equal(await readFile(path.join(workspace, "note.txt"), "utf8"), "from runner");
  assert.equal((await host.request({ method: "read", path: "note.txt" })).result.content, "from runner");
});
test("keeps the host alive after a rejected Runner operation", async () => {
  const denied = await host.request({ method: "run", command: "node", args: ["-e", "process.exit(0)"] });
  assert.equal(denied.error.code, "COMMAND_NOT_ALLOWED");
  assert.equal((await host.request({ method: "status" })).ok, true);
});
test("rejects requests after shutdown", async () => {
  await host.request({ method: "status" }); await host.stop();
  await assert.rejects(host.request({ method: "status" }), /closed/);
});
