# Breezy Runner prototype

A small independent Node.js process prototype for validating the Runner protocol boundary. It is deliberately isolated from the UI and does not execute arbitrary shell commands.

## Run

```sh
node experiments/runner-prototype/runner.mjs --workspace /path/to/project
```

The process reads one JSON request per stdin line and writes one JSON response per stdout line. Protocol version is currently `1`.

Example:

```json
{"version":1,"id":"1","method":"status"}
{"version":1,"id":"2","method":"list"}
{"version":1,"id":"3","method":"read","path":"README.md"}
{"version":1,"id":"4","method":"run","command":"git","args":["--version"]}
```

## Supported methods

- `status`
- `list` (workspace root or a relative directory)
- `read` (UTF-8 text, maximum 1 MiB)
- `write` (UTF-8 text, maximum 1 MiB; creates or replaces a file in an existing directory)
- `run` (only exact `node --version` or `git --version` diagnostics)

No shell is invoked. Command arguments are structured and allowlisted. Command execution has a 10-second timeout and combined stdout/stderr is capped at 64 KiB. Request lines are capped at 1 MiB; the process serializes requests and bounds its pending queue.

## Important security boundary

This is an engineering prototype, **not a production sandbox or a security boundary**. It demonstrates process separation, a versioned JSONL protocol, workspace-relative path checks, symlink escape rejection, bounded I/O and a tiny command allowlist. Node's path checks and ordinary filesystem APIs do not eliminate time-of-check/time-of-use races. Production Runner must use OS-enforced isolation and stronger handle-relative filesystem operations where available, plus the central Breezy permission engine.

The prototype does not provide approvals, arbitrary terminal access, process trees/job objects, durable operation records, secrets management, network policy, or crash recovery. Do not expose it to untrusted local clients or use it to run untrusted projects.
