# Breezy Harness MVP delivery scorecard

**Status:** Initial baseline; scope and weights require product-owner review  
**Baseline date:** 2026-12-22

## What "50% complete" means

Do not calculate completion from commits, lines of code, mock screens or successful compilation. A capability counts as complete only when it is implemented, connected to the real runtime, covered by automated tests, and usable in a packaged desktop build. Partial capabilities receive partial credit only when their acceptance criteria are explicit.

This scorecard defines a first usable developer MVP, not every long-term Breezy Harness ambition.

## MVP workstreams

| Workstream | Weight | Current evidence | Status |
|---|---:|---|---|
| Desktop shell and packaging | 10% | Theia Electron POC packaging is implemented. Windows package launch passed in a previous run; the earlier Linux smoke test failed. The current explicit-executable smoke-test path is being revalidated with the first Breezy extension. | Partial |
| Real project/workspace | 15% | A native Theia view now reads actual workspace roots and listens for workspace changes; its Open Project Folder action delegates to Theia. File edit/save and external-change acceptance tests remain outstanding. | Not complete |
| Runner and safe execution | 20% | An isolated JSONL Runner prototype supports scoped list/read/write and two exact diagnostic commands. Cross-platform CI now tests protocol behavior, separate-process startup, path traversal, symlink escape, oversized input and duplicate in-flight IDs. No Theia integration or OS sandbox. | Prototype |
| Harness Core and durable lifecycle | 15% | Deterministic run lifecycle state machine and unit tests exist; durable SQLite event store/recovery not implemented. | Partial |
| Agent/model runtime | 15% | Architecture direction exists; no connected model/provider/agent execution in desktop POC. | Not complete |
| Human-agent collaboration UX | 10% | React interaction prototype and design foundation exist; not connected to real operation state. | Partial |
| Permissions, approvals and security | 10% | A pure deterministic permission evaluator now covers default-deny, scope matching, expiry, deny precedence and approval-required decisions. It is not yet enforced by Runner/Core or backed by durable approval records. | Prototype |
| Browser and tool integrations | 5% | Official Obscura v0.2.9 binaries pass MCP navigation, fill, click, snapshot and PNG screenshot smoke tests on Windows/Linux. No Breezy BrowserAdapter or production integration yet. | Prototype |

## Current honest baseline

The repository has meaningful architecture, UI design, a React prototype, a deterministic lifecycle foundation, a packaged Theia desktop feasibility build, a first native Theia workspace view, a separate-process Runner prototype with cross-platform protocol regression tests, an Obscura browser spike, and a pure permission-policy evaluator. The Developer Mode configuration foundation defines layered defaults/user/workspace/project settings, strict validation, user-controlled repository/agent topology and settings visibility. It also has schema-validated profile export and a bounded import-preview function that rejects unknown fields and requires confirmation before persistence. The Theia workspace view now exposes real preference-backed controls for Standard/Developer mode, repository count, agents per project, agent context and adaptive layout. These are useful working slices, not a complete settings center or runtime integration.

It does **not** yet have a usable end-to-end agent development workflow.

The desktop POC packaging and startup still require a fresh successful Windows/Linux run with the updated Breezy preferences included. The Runner prototype proves a versioned JSONL process seam, bounded request framing and basic workspace-scoped operations; it does not prove OS-enforced isolation, robust filesystem race protection, permission approvals, durable operation records, or integration with Theia. The permission evaluator proves deterministic policy decisions only; it does not enforce them at the process boundary. Obscura's passing fixture proves the binary/MCP interface works on both OSes, not broad website compatibility or a Breezy integration. Agents cannot yet execute real development tasks through this stack.

Do not report a numeric percentage until the acceptance criteria below are tested. A rough weighted estimate would currently be well below 50%; presenting the product as half complete would be misleading.

## Definition of first usable MVP

A user can:
1. Install and launch Breezy Harness on Windows and Linux.
2. Open a real local project and browse, edit and save files.
3. Start a real Runner with a narrow authenticated local protocol.
4. Run approved terminal/process operations through Runner, not the UI renderer.
5. Configure a model/provider and start a real agent task.
6. Inspect the plan, tool calls, file changes, output and evidence.
7. Pause, redirect and cancel the task.
8. Approve or deny permission-gated actions.
9. Restart the UI and recover the actual task/run history without inventing success.
10. Use an isolated browser session through a replaceable BrowserAdapter.

## Suggested delivery order

### Foundation
- Complete Theia POC acceptance: real workspace open/edit/save, external file change, custom Breezy extension and preference-backed Developer Mode.
- Define versioned Core↔Runner protocol and operation state model.
- Harden the independent Runner with OS IPC, authentication, OS-enforced isolation, workspace path validation and graceful shutdown.
- Add process execution with structured argv, explicit executable allowlist, cancellation, bounded output and timeout.
- Enforce the permission evaluator immediately before each protected operation and persist decisions/approvals.
- Persist and migrate Developer Mode configuration profiles; add an import/export confirmation UI; snapshot config revisions into missions.

### Real product workflow
- Connect Theia workspace and terminal presentation to Runner services.
- Persist run/task/event records in SQLite with migrations and append-only events.
- Implement central permission checks and approval records before any sensitive operation.
- Add one real AgentAdapter and one provider path; no silent fallback.
- Stream truthful activity and results into the workspace.

### Usability and recovery
- Implement pause/cancel/redirect and durable restart recovery.
- Add checkpoints and file-change conflict detection.
- Add BrowserAdapter behind a backend-neutral interface; Obscura remains experimental until its spike passes.

## Release gates

A workstream is complete only when:
- Its acceptance tests pass on Windows and Linux where applicable.
- Failures are visible and recoverable.
- Permissions are enforced outside the UI.
- No fake status/progress/data are used.
- Documentation matches actual behavior.
- The feature is included in the downloadable desktop package.

## Today's engineering target

The current delivery step is to validate the first native Theia workspace extension in the packaged Windows/Linux app, then connect the Runner through a trusted backend boundary. Do not count the workspace view or passing Runner protocol tests as an end-to-end agent workflow.
