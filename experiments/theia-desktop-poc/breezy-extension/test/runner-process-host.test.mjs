import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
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


test("does not inherit provider credentials or Node injection settings by default", async () => {
  const entry = path.join(temp, "env-probe.mjs");
  await writeFile(entry, [
    'import { createInterface } from "node:readline";',
    'const input = createInterface({ input: process.stdin });',
    'input.on("line", line => { const request = JSON.parse(line); process.stdout.write(JSON.stringify({ id: request.id, ok: true, result: { secret: process.env.BREEZY_TEST_SECRET ?? null, nodeOptions: process.env.NODE_OPTIONS ?? null } }) + "\\n"); });'
  ].join("\n"));
  const originalSecret = process.env.BREEZY_TEST_SECRET;
  const originalOptions = process.env.NODE_OPTIONS;
  process.env.BREEZY_TEST_SECRET = "must-not-leak";
  process.env.NODE_OPTIONS = "--require=unexpected";
  const isolated = new RunnerProcessHost({
    workspaceRoot: workspace,
    runnerEntry: entry
  });
  try {
    try {
      const response = await isolated.request({ method: "status" });
      assert.deepEqual(response.result, { secret: null, nodeOptions: null });
    } finally {
      if (originalSecret === undefined) delete process.env.BREEZY_TEST_SECRET;
      else process.env.BREEZY_TEST_SECRET = originalSecret;
      if (originalOptions === undefined) delete process.env.NODE_OPTIONS;
      else process.env.NODE_OPTIONS = originalOptions;
    }
  } finally {
    await isolated.stop();
  }
});
