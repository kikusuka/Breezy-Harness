import { spawn } from "node:child_process";
import { lstat, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PROTOCOL_VERSION = 1;
const MAX_LINE_BYTES = 1024 * 1024;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_OUTPUT_BYTES = 64 * 1024;
const COMMAND_TIMEOUT_MS = 100_000;
const MAX_PENDING_REQUESTS = 64;

class RunnerError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function isWithin(root, target) {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}

function validateRelativePath(value) {
  if (typeof value !== "string" || value.length === 0 || value.includes("\0") || path.isAbsolute(value)) {
    throw new RunnerError("INVALID_PATH", "A non-empty workspace-relative path is required.");
  }
  if (/^[a-zA-Z]:/.test(value) || value.split(/[\\/]+/).includes("..")) {
    throw new RunnerError("INVALID_PATH", "Absolute paths and parent-directory traversal are not allowed.");
  }
  return value;
}

export async function createRunner(workspacePath) {
  const root = await realpath(path.resolve(workspacePath));
  const rootInfo = await lstat(root);
  if (!rootInfo.isDirectory()) throw new RunnerError("INVALID_WORKSPACE", "Workspace root must be a directory.");

  async function resolveExisting(relativePath) {
    const relative = validateRelativePath(relativePath);
    const lexical = path.resolve(root, relative);
    if (!isWithin(root, lexical)) throw new RunnerError("OUTSIDE_WORKSPACE", "Path is outside the selected workspace.");
    let canonical;
    try {
      canonical = await realpath(lexical);
    } catch (error) {
      if (error?.code === "ENOENT") throw new RunnerError("NOT_FOUND", "Workspace path does not exist.");
      throw error;
    }
    if (!isWithin(root, canonical)) throw new RunnerError("OUTSIDE_WORKSPACE", "Symlink target is outside the selected workspace.");
    return canonical;
  }

  async function resolveWriteTarget(relativePath) {
    const relative = validateRelativePath(relativePath);
    const lexical = path.resolve(root, relative);
    if (!isWithin(root, lexical) || lexical === root) {
      throw new RunnerError("OUTSIDE_WORKSPACE", "Write target must be a file inside the selected workspace.");
    }
    const parent = await realpath(path.dirname(lexical));
    if (!isWithin(root, parent)) throw new RunnerError("OUTSIDE_WORKSPACE", "Parent directory is outside the selected workspace.");
    const target = path.join(parent, path.basename(lexical));
    try {
      const info = await lstat(target);
      if (info.isSymbolicLink()) throw new RunnerError("SYMLINK_WRITE_DENIED", "Writing through symbolic links is not allowed.");
      if (!info.isFile()) throw new RunnerError("INVALID_TARGET", "Write target must be a regular file.");
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    return target;
  }

  async function runApprovedCommand(command, args) {
    if (typeof command !== "string" || !Array.isArray(args) || !args.every(value => typeof value === "string")) {
      throw new RunnerError("INVALID_REQUEST", "Command and string arguments are required.");
    }
    const fixedCommands = [
      ["node", ["--version"]], ["git", ["--version"]], ["npm", ["--version"]],
      ["pnpm", ["--version"]], ["yarn", ["--version"]],
      ["git", ["status", "--short"]], ["git", ["diff", "--stat"]],
      ["git", ["diff", "--check"]], ["git", ["log", "-5", "--oneline"]],
    ];
    const isFixedCommand = fixedCommands.some(([name, expected]) =>
      name === command && expected.length === args.length && expected.every((value, index) => value === args[index]));
    let useShell = false;
    if (!isFixedCommand) {
      const scripts = new Set(["test", "build", "typecheck", "lint", "check"]);
      let script;
      if (["npm", "pnpm", "yarn"].includes(command)) {
        if (args.length === 1 && scripts.has(args[0])) script = args[0];
        else if (args.length === 2 && args[0] === "run" && scripts.has(args[1])) script = args[1];
      }
      if (!script) {
        throw new RunnerError("COMMAND_NOT_ALLOWED", "Only fixed diagnostics, read-only Git inspection, and package scripts (test, build, typecheck, lint, check) are allowed.");
      }
      let manifest;
      try {
        const manifestPath = await resolveExisting("package.json");
        const manifestInfo = await lstat(manifestPath);
        if (!manifestInfo.isFile() || manifestInfo.size > MAX_FILE_BYTES) throw new Error("Invalid package manifest size.");
        manifest = JSON.parse(await readFile(manifestPath, "utf8"));
      } catch {
        throw new RunnerError("PACKAGE_SCRIPT_UNAVAILABLE", "A valid workspace package.json is required to run project scripts.");
      }
      if (!manifest || !manifest.scripts || typeof manifest.scripts[script] !== "string" || !manifest.scripts[script].trim()) {
        throw new RunnerError("PACKAGE_SCRIPT_UNAVAILABLE", "The workspace does not declare the requested " + script + " script.");
      }
      // Windows package managers are .cmd shims. Shell execution is enabled only
      // after both the executable and the complete argument list passed the allowlist.
      useShell = process.platform === "win32";
    }
    return await new Promise((resolve, reject) => {
      let stdout = "";
      let stderr = "";
      let outputBytes = 0;
      let timedOut = false;
      let outputExceeded = false;
      const child = spawn(command, args, {
        cwd: root, shell: useShell, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
      });
      const timer = setTimeout(() => { timedOut = true; child.kill(); }, COMMAND_TIMEOUT_MS);
      const collect = (target) => (chunk) => {
        outputBytes += chunk.length;
        if (outputBytes > MAX_OUTPUT_BYTES) { outputExceeded = true; child.kill(); return; }
        if (target === "stdout") stdout += chunk.toString("utf8");
        else stderr += chunk.toString("utf8");
      };
      child.stdout.on("data", collect("stdout"));
      child.stderr.on("data", collect("stderr"));
      child.once("error", error => {
        clearTimeout(timer);
        reject(new RunnerError("PROCESS_START_FAILED", error.message));
      });
      child.once("close", code => {
        clearTimeout(timer);
        if (outputExceeded) return reject(new RunnerError("OUTPUT_LIMIT", "Command output exceeded the 64 KiB limit."));
        if (timedOut) return reject(new RunnerError("COMMAND_TIMEOUT", "Command exceeded the 100 second time limit."));
        resolve({ exitCode: code ?? -1, stdout, stderr });
      });
    });
  }

  async function handle(request) {
    const id = request && (typeof request.id === "string" || typeof request.id === "number") ? request.id : null;
    try {
      if (!request || typeof request !== "object" || Array.isArray(request) || id === null) {
        throw new RunnerError("INVALID_REQUEST", "Each request must be an object with a string or numeric id.");
      }
      if (request.version !== PROTOCOL_VERSION) throw new RunnerError("VERSION_MISMATCH", "Unsupported Runner protocol version.");
      if (typeof request.method !== "string") throw new RunnerError("INVALID_REQUEST", "Request method is required.");

      let result;
      switch (request.method) {
        case "status":
          result = { protocolVersion: PROTOCOL_VERSION, state: "ready" };
          break;
        case "list": {
          const directory = request.path ? await resolveExisting(request.path) : root;
          const info = await lstat(directory);
          if (!info.isDirectory()) throw new RunnerError("NOT_DIRECTORY", "Requested path is not a directory.");
          const entries = await readdir(directory, { withFileTypes: true });
          result = entries.map((entry) => ({
            name: entry.name,
            kind: entry.isDirectory() ? "directory" : entry.isFile() ? "file" : entry.isSymbolicLink() ? "symlink" : "other",
          }));
          break;
        }
        case "read": {
          const file = await resolveExisting(request.path);
          const info = await lstat(file);
          if (!info.isFile()) throw new RunnerError("NOT_FILE", "Requested path is not a regular file.");
          if (info.size > MAX_FILE_BYTES) throw new RunnerError("FILE_TOO_LARGE", "Files larger than 1 MiB cannot be read by this prototype.");
          result = { content: await readFile(file, "utf8") };
          break;
        }
        case "write": {
          if (typeof request.content !== "string") throw new RunnerError("INVALID_REQUEST", "Write content must be a string.");
          if (Buffer.byteLength(request.content, "utf8") > MAX_FILE_BYTES) throw new RunnerError("FILE_TOO_LARGE", "Writes are limited to 1 MiB.");
          const file = await resolveWriteTarget(request.path);
          await writeFile(file, request.content, { encoding: "utf8", flag: "w", mode: 0o600 });
          result = { written: true, bytes: Buffer.byteLength(request.content, "utf8") };
          break;
        }
        case "run":
          result = await runApprovedCommand(request.command, request.args);
          break;
        default:
          throw new RunnerError("UNKNOWN_METHOD", `Unknown Runner method: ${request.method}`);
      }
      return { id, ok: true, result };
    } catch (error) {
      return {
        id,
        ok: false,
        error: {
          code: error instanceof RunnerError ? error.code : "OPERATION_FAILED",
          message: error instanceof Error ? error.message : "Unknown Runner failure.",
        },
      };
    }
  }

  return { handle, workspaceRoot: root };
}

async function start() {
  const workspaceIndex = process.argv.indexOf("--workspace");
  const workspacePath = workspaceIndex >= 0 ? process.argv[workspaceIndex + 1] : null;
  if (!workspacePath) {
    process.stderr.write("Usage: node runner.mjs --workspace <directory>\n");
    process.exitCode = 2;
    return;
  }

  let runner;
  try {
    runner = await createRunner(workspacePath);
  } catch (error) {
    process.stderr.write(`Runner startup failed: ${error.message}\n`);
    process.exitCode = 2;
    return;
  }

  let queue = Promise.resolve();
  let pending = 0;
  const pendingIds = new Set();
  let buffered = Buffer.alloc(0);
  let droppingOversizedLine = false;

  const respond = (response) => {
    process.stdout.write(JSON.stringify(response) + "\n");
  };

  const processLine = (line) => {
    if (pending >= MAX_PENDING_REQUESTS) {
      respond({ id: null, ok: false, error: { code: "BUSY", message: "Runner request queue is full." } });
      return;
    }

    let request;
    try {
      request = JSON.parse(line);
    } catch {
      respond({ id: null, ok: false, error: { code: "INVALID_JSON", message: "Request must be valid JSON." } });
      return;
    }

    const id = request && (typeof request.id === "string" || typeof request.id === "number")
      ? request.id
      : null;
    if (id !== null && pendingIds.has(id)) {
      respond({ id, ok: false, error: { code: "DUPLICATE_REQUEST_ID", message: "A request with this ID is already pending." } });
      return;
    }

    pending += 1;
    if (id !== null) pendingIds.add(id);
    queue = queue.then(async () => {
      const response = await runner.handle(request);
      respond(response);
    }).catch((error) => {
      process.stderr.write(`Runner request queue failed: ${error.message}\n`);
    }).finally(() => {
      pending -= 1;
      if (id !== null) pendingIds.delete(id);
    });
  };

  process.stdin.on("data", (chunk) => {
    let offset = 0;
    while (offset < chunk.length) {
      if (droppingOversizedLine) {
        const newline = chunk.indexOf(0x0a, offset);
        if (newline === -1) return;
        droppingOversizedLine = false;
        offset = newline + 1;
        continue;
      }

      const newline = chunk.indexOf(0x0a, offset);
      const end = newline === -1 ? chunk.length : newline;
      const segment = chunk.subarray(offset, end);
      if (buffered.length + segment.length > MAX_LINE_BYTES) {
        buffered = Buffer.alloc(0);
        respond({ id: null, ok: false, error: { code: "REQUEST_TOO_LARGE", message: "Request exceeds 1 MiB." } });
        if (newline === -1) {
          droppingOversizedLine = true;
          return;
        }
        offset = newline + 1;
        continue;
      }

      buffered = Buffer.concat([buffered, segment]);
      if (newline === -1) return;
      processLine(buffered.toString("utf8"));
      buffered = Buffer.alloc(0);
      offset = newline + 1;
    }
  });

  process.stdin.on("end", () => {
    if (buffered.length > 0) processLine(buffered.toString("utf8"));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start();
}
