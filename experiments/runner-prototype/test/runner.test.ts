import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRunner } from "../runner.mjs";

describe("isolated Runner prototype", () => {
  let temp;
  let workspace;
  let outside;
  let runner;

  beforeEach(async () => {
    temp = await mkdtemp(path.join(os.tmpdir(), "breezy-runner-"));
    workspace = path.join(temp, "workspace");
    outside = path.join(temp, "outside");
    await mkdir(workspace);
    await mkdir(outside);
    await writeFile(path.join(workspace, "hello.txt"), "hello");
    await writeFile(path.join(outside, "secret.txt"), "private");
    runner = await createRunner(workspace);
  });

  afterEach(async () => {
    await rm(temp, { recursive: true, force: true });
  });

  const call = (method, extra = {}, id = "test-1") =>
    runner.handle({ version: 1, id, method, ...extra });

  it("reports protocol and runner readiness", async () => {
    const response = await call("status");
    expect(response.ok).toBe(true);
    expect(response.result).toEqual({ protocolVersion: 1, state: "ready" });
  });

  it("lists and reads workspace files", async () => {
    const listing = await call("list");
    expect(listing.result).toContainEqual({ name: "hello.txt", kind: "file" });
    const read = await call("read", { path: "hello.txt" });
    expect(read.result.content).toBe("hello");
  });

  it("writes a file inside the selected workspace", async () => {
    const write = await call("write", { path: "new.txt", content: "created" });
    expect(write.ok).toBe(true);
    expect(await readFile(path.join(workspace, "new.txt"), "utf8")).toBe("created");
    const update = await call("write", { path: "hello.txt", content: "updated" });
    expect(update.ok).toBe(true);
    expect(await readFile(path.join(workspace, "hello.txt"), "utf8")).toBe("updated");
  });

  it("rejects parent traversal and absolute paths", async () => {
    const traversal = await call("read", { path: "../outside/secret.txt" });
    expect(traversal.ok).toBe(false);
    expect(traversal.error.code).toBe("INVALID_PATH");

    const absolute = await call("read", { path: path.join(outside, "secret.txt") });
    expect(absolute.ok).toBe(false);
    expect(absolute.error.code).toBe("INVALID_PATH");
  });

  it("rejects symlinks that point outside the workspace", async () => {
    const link = path.join(workspace, "outside-link.txt");
    try {
      await symlink(path.join(outside, "secret.txt"), link);
    } catch {
      return; // Symlink creation can require elevated privileges on Windows.
    }
    const response = await call("read", { path: "outside-link.txt" });
    expect(response.ok).toBe(false);
    expect(response.error.code).toBe("OUTSIDE_WORKSPACE");
  });

  it("rejects arbitrary commands and runs only exact diagnostics", async () => {
    const denied = await call("run", { command: "node", args: ["-e", "process.exit(0)"] });
    expect(denied.ok).toBe(false);
    expect(denied.error.code).toBe("COMMAND_NOT_ALLOWED");

    const allowed = await call("run", { command: "node", args: ["--version"] });
    expect(allowed.ok).toBe(true);
    expect(allowed.result.exitCode).toBe(0);
    expect(allowed.result.stdout.trim()).toMatch(/^v\d+/);
  });

  it("rejects unsupported protocol versions and methods", async () => {
    expect((await runner.handle({ version: 99, id: 1, method: "status" })).error.code).toBe("VERSION_MISMATCH");
    expect((await call("delete", {})).error.code).toBe("UNKNOWN_METHOD");
  });

  it("rejects oversized JSONL lines without buffering them indefinitely", async () => {
    const entry = path.resolve("experiments/runner-prototype/runner.mjs");
    const child = spawn(process.execPath, [entry, "--workspace", workspace], { stdio: ["pipe", "pipe", "pipe"] });
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const responsePromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Runner did not reject oversized input")), 5000);
      lines.once("line", (line) => {
        clearTimeout(timer);
        resolve(JSON.parse(line));
      });
      child.once("error", reject);
    });

    child.stdin.write("x".repeat(1024 * 1024 + 1));
    child.stdin.write("\\n");
    const response = await responsePromise;
    expect(response).toMatchObject({ id: null, ok: false, error: { code: "REQUEST_TOO_LARGE" } });
    child.stdin.end();
    lines.close();
    child.kill();
  });

  it("rejects duplicate request IDs while an earlier request is pending", async () => {
    const entry = path.resolve("experiments/runner-prototype/runner.mjs");
    const child = spawn(process.execPath, [entry, "--workspace", workspace], { stdio: ["pipe", "pipe", "pipe"] });
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const responsesPromise = new Promise((resolve, reject) => {
      const responses = [];
      const timer = setTimeout(() => reject(new Error("Runner did not return both responses")), 5000);
      lines.on("line", (line) => {
        responses.push(JSON.parse(line));
        if (responses.length === 2) {
          clearTimeout(timer);
          resolve(responses);
        }
      });
      child.once("error", reject);
    });

    const request = JSON.stringify({ version: 1, id: "duplicate-1", method: "status" });
    child.stdin.write(request + "\\n" + request + "\\n");
    const responses = await responsesPromise;
    expect(responses.filter((item) => item.ok).length).toBe(1);
    expect(responses.find((item) => item.error)?.error.code).toBe("DUPLICATE_REQUEST_ID");
    child.stdin.end();
    lines.close();
    child.kill();
  });

  it("runs as a separate JSONL process", async () => {
    const entry = path.resolve("experiments/runner-prototype/runner.mjs");
    const child = spawn(process.execPath, [entry, "--workspace", workspace], { stdio: ["pipe", "pipe", "pipe"] });
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const responsePromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Runner process did not respond")), 5000);
      lines.once("line", (line) => {
        clearTimeout(timer);
        resolve(JSON.parse(line));
      });
      child.once("error", reject);
    });
    child.stdin.write(JSON.stringify({ version: 1, id: "process-1", method: "status" }) + "\n");
    const response = await responsePromise;
    expect(response).toEqual({ id: "process-1", ok: true, result: { protocolVersion: 1, state: "ready" } });
    child.stdin.end();
    lines.close();
    child.kill();
  });
});
