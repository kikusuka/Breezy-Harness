import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";

const MAX_LINE = 1024 * 1024;
const MAX_PENDING = 64;
const RUNNER_ENV_KEYS = ["PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR"];

/** Pass only runtime essentials to Runner; never inherit provider/API credentials or NODE_OPTIONS. */
export function createRunnerEnvironment(source = process.env) {
  const env = {};
  for (const key of RUNNER_ENV_KEYS) {
    const value = source[key];
    if (typeof value === "string" && value.length > 0) env[key] = value;
  }
  return Object.freeze(env);
}

export class RunnerProcessHost {
  constructor({ workspaceRoot, runnerEntry, timeoutMs = 15000, nodePath = process.execPath, env = createRunnerEnvironment() }) {
    if (!workspaceRoot || !runnerEntry) throw new Error("workspaceRoot and runnerEntry are required.");
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) throw new Error("Invalid Runner timeout.");
    Object.assign(this, { workspaceRoot: path.resolve(workspaceRoot), runnerEntry: path.resolve(runnerEntry), timeoutMs, nodePath, env });
    this.pending = new Map(); this.buffer = Buffer.alloc(0); this.nextId = 0; this.closed = false; this.stderrTail = "";
  }
  async start() {
    if (this.closed) throw new Error("Runner host is closed.");
    if (this.child && this.child.exitCode === null && this.child.signalCode === null) return;
    const child = spawn(this.nodePath, [this.runnerEntry, "--workspace", this.workspaceRoot], {
      cwd: this.workspaceRoot, env: this.env, shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"]
    });
    this.child = child;
    child.stdout.on("data", chunk => this.onStdout(chunk));
    child.stderr.on("data", chunk => { this.stderrTail = (this.stderrTail + chunk.toString("utf8")).slice(-8192); });
    child.on("error", error => this.failAll(new Error("Runner process error: " + error.message)));
    child.on("close", (code, signal) => {
      if (this.child === child) this.failAll(new Error("Runner exited (code=" + code + ", signal=" + signal + "). " + this.stderrTail));
    });
    try { await once(child, "spawn"); } catch (error) { this.failAll(error); throw error; }
  }
  async request(request) {
    await this.start();
    if (this.closed) throw new Error("Runner host is closed.");
    if (this.pending.size >= MAX_PENDING) throw new Error("Runner request queue is full.");
    if (!request || typeof request !== "object" || Array.isArray(request)) throw new Error("Runner request must be an object.");
    const id = request.id === undefined ? String(++this.nextId) : request.id;
    if (typeof id !== "string" || !id.trim()) throw new Error("Runner request ID must be a non-empty string.");
    if (this.pending.has(id)) throw new Error("Runner request ID is already in flight.");
    const line = Buffer.from(JSON.stringify({ ...request, version: 1, id }) + "\n", "utf8");
    if (line.length > MAX_LINE) throw new Error("Runner request exceeds 1 MiB.");
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error("Runner request timed out.")); }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(line, error => {
        if (!error) return;
        const item = this.pending.get(id);
        if (item) { clearTimeout(item.timer); this.pending.delete(id); reject(error); }
      });
    });
  }
  onStdout(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    if (this.buffer.length > MAX_LINE && this.buffer.indexOf(10) < 0) {
      this.failAll(new Error("Runner response line exceeds 1 MiB.")); this.child?.kill(); return;
    }
    for (;;) {
      const newline = this.buffer.indexOf(10);
      if (newline < 0) return;
      const line = this.buffer.subarray(0, newline); this.buffer = this.buffer.subarray(newline + 1);
      if (line.length > MAX_LINE) { this.failAll(new Error("Runner response line exceeds 1 MiB.")); this.child?.kill(); return; }
      let response;
      try { response = JSON.parse(line.toString("utf8")); }
      catch { this.failAll(new Error("Runner emitted invalid JSON.")); this.child?.kill(); return; }
      const item = response && this.pending.get(String(response.id));
      if (item) { clearTimeout(item.timer); this.pending.delete(String(response.id)); item.resolve(response); }
    }
  }
  failAll(error) {
    for (const item of this.pending.values()) { clearTimeout(item.timer); item.reject(error); }
    this.pending.clear();
  }
  async stop({ forceAfterMs = 2000 } = {}) {
    if (this.closed) return;
    this.closed = true; this.failAll(new Error("Runner host stopped."));
    const child = this.child;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    child.stdin.end();
    const timer = setTimeout(() => child.kill(), forceAfterMs);
    try { await once(child, "close"); } finally { clearTimeout(timer); }
  }
}
