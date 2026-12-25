import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRunner } from "./runner.mjs";

const workspaces = [];

async function createWorkspace(scripts = { test: "node --version" }) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "breezy-runner-test-"));
  workspaces.push(directory);
  await writeFile(path.join(directory, "package.json"), JSON.stringify({ private: true, scripts }), "utf8");
  return { directory, runner: await createRunner(directory) };
}

afterEach(async () => {
  await Promise.all(workspaces.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

describe("Runner approved command boundary", () => {
  it("runs a declared package test script after the caller has obtained approval", async () => {
    const { runner } = await createWorkspace();
    const response = await runner.handle({
      version: 1, id: "npm-test", method: "run", command: "npm", args: ["test"],
    });
    expect(response).toMatchObject({ ok: true, result: { exitCode: 0 } });
    expect(response.result.stdout).toMatch(/v\d+\./);
  });

  it("allows only declared, named package scripts", async () => {
    const { runner } = await createWorkspace({ build: "node --version" });
    const allowed = await runner.handle({
      version: 1, id: "npm-build", method: "run", command: "npm", args: ["run", "build"],
    });
    expect(allowed).toMatchObject({ ok: true, result: { exitCode: 0 } });

    const missing = await runner.handle({
      version: 1, id: "npm-lint", method: "run", command: "npm", args: ["run", "lint"],
    });
    expect(missing).toMatchObject({ ok: false, error: { code: "PACKAGE_SCRIPT_UNAVAILABLE" } });
  });

  it("rejects arbitrary commands, extra arguments and shell chaining", async () => {
    const { runner } = await createWorkspace();
    for (const [command, args] of [
      ["node", ["-e", "process.exit(0)"]],
      ["npm", ["run", "test", "&&", "whoami"]],
      ["npm", ["install"]],
      ["git", ["status", "--short", "&&", "whoami"]],
    ]) {
      const response = await runner.handle({
        version: 1, id: command + "-" + args.join("-"), method: "run", command, args,
      });
      expect(response).toMatchObject({ ok: false, error: { code: "COMMAND_NOT_ALLOWED" } });
    }
  });
});
