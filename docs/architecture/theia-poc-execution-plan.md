# Theia desktop proof-of-concept execution plan

**Status:** Implementation plan; no framework adoption decision  
**Date:** 2026-12-11  
**Branch:** `research/theia-poc-execution-plan`

## Goal

Prove or reject the current Theia + Electron recommendation with the smallest useful desktop application. This is a disposable architecture experiment, not a migration of the existing React prototype.

The POC must answer five questions:

1. Can Breezy ship a branded Theia desktop workbench on Windows and Linux without maintaining a fork?
2. Can it open and edit a real local project reliably?
3. Can a separate Runner execute only explicitly permitted operations?
4. Can the desktop reconnect to that Runner after the UI closes and reopens?
5. Is the resulting build and runtime footprint acceptable?

## Important update from current Theia documentation

The current *Build your own IDE/Tool* guide recommends starting with the Yeoman generator because it is the quickest route to a custom application. It creates a monorepo with separate Electron and browser application packages plus a sample extension. Breezy's product target remains desktop-first; the generated browser package is scaffolding, not a commitment to ship a browser product.

The guide's example package manifest explicitly warns that its snippets may be outdated. Therefore, use the generator's current output as the source of truth, inspect the exact versions it selected, and pin them before implementation. Do not copy old dependency versions or assume a version range from an example.

The current guide also documents Electron 44 for Theia 1.77 and notes a Linux native-build requirement of GCC 13 or Clang. This makes the native toolchain a real POC risk, not a detail to postpone.

## Scope

### Build

- A custom Theia Electron application with Breezy product name and icon placeholder.
- One custom Breezy view or widget, with no fake agent activity.
- A real local workspace: select a folder, browse files, edit/save a text file, and observe an external file change.
- A standalone Runner process with a deliberately tiny API.
- A mock Harness Core service or protocol seam; no model calls.
- A reconnect demonstration after closing and reopening the desktop window.
- Windows and Linux build/package smoke checks.

### Explicitly out of scope

- Migrating the current Vite/React prototype.
- Model providers, model routing, prompt management, or agent execution.
- Swarms, task scheduler, mission system, long-term memory, MCP marketplace, or cloud sync.
- Full sandbox implementation, installer signing, auto-updates, or production release.
- A browser-distributed Breezy product.

## Proposed repository layout for the experiment

Keep the POC isolated so it can be deleted without damaging the existing prototype:

```text
experiments/theia-desktop-poc/
  README.md
  package.json                 # generated workspace root; pin toolchain
  electron-app/                # generated Theia Electron target
  browser-app/                 # generator output; not a product target
  breezy-extension/            # custom Breezy view/contributions
  runner/
    package.json
    src/
      index.ts
      protocol.ts
  harness-core-mock/
    package.json
    src/
      index.ts
  docs/
    test-results.md
```

The actual generator output may differ. Preserve its generated structure where practical rather than forcing this illustrative layout onto it.

## Execution sequence

### 0. Record the machine and toolchain

Before generating anything, record:

- OS edition/version and architecture.
- Node.js and npm versions.
- Yarn version expected by the generated workspace.
- Python version.
- Git version.
- Windows: Visual Studio Build Tools and C++ workload availability.
- Linux: compiler, make, and required Electron native build dependencies.

Do not upgrade or install system-wide tools silently. Document what is missing and choose the least disruptive installation path.

### 1. Generate the smallest Theia app

Follow the current official generator guide:

```sh
npm install -g yo generator-theia-extension
mkdir experiments/theia-desktop-poc
cd experiments/theia-desktop-poc
yo theia-extension
```

Select the minimal Hello World extension option. Inspect the generated workspace and exact package versions. Keep only the Electron target in the POC's run/build scripts. Do not use floating `latest` versions in committed manifests.

The generator currently creates both browser and Electron packages. That is acceptable as generator output, but CI and acceptance testing must target the Electron desktop app.

### 2. Prove local workspace behavior

Use Theia's existing filesystem, editor, navigator, and workspace contributions. Do not write a custom editor or file explorer.

Acceptance checks:

- Open a user-selected temporary test folder.
- Create, open, edit, and save a plain text file.
- Confirm the bytes on disk match the saved contents.
- Modify the same file externally and confirm the editor detects the change or presents a conflict/reload choice.
- Confirm closing the app does not corrupt the workspace.

### 3. Add one Breezy extension

Add a single identifiable Breezy view and command. It should show truthful connection state only:

- Runner disconnected.
- Runner connected.
- Operation running.
- Operation completed or failed, with an actual result.

No simulated mission progress, fabricated logs, or decorative agent messages. The extension is a thin client; it must not become the permission boundary.

### 4. Add a narrow independent Runner

The Runner is a separate OS process, not a renderer callback and not a child whose lifetime is inherently tied to the desktop window.

For this POC, expose only a minimal, typed operation contract:

- `getStatus`
- `listWorkspaceEntries` scoped to the selected workspace
- `readTextFile` and `writeTextFile` scoped to the selected workspace
- `runAllowedCommand` for a tiny hard-coded set of harmless diagnostic commands

Security constraints:

- Bind local IPC to loopback or an OS-local IPC mechanism; never expose a public network listener.
- Authenticate the desktop-to-Runner connection with a short-lived per-launch capability.
- Validate every request in the Runner, including workspace boundaries and operation arguments.
- Use an allowlist of executable names and structured argument arrays; never concatenate user input into a shell command.
- Reject path traversal and symlink escapes; resolve and verify canonical paths before file operations.
- Do not expose arbitrary shell, environment dumps, credential files, or unrestricted filesystem access.
- The UI may request an operation, but only the Runner decides whether it is permitted.
- Log operation IDs and outcomes without logging secrets or environment contents.

This is a protocol/security-boundary spike, not a claim that a production sandbox is complete.

### 5. Prove reconnect and durable state seam

- Start the Runner independently.
- Connect the Theia frontend and request status.
- Start one harmless operation and record its operation ID and state in the Runner.
- Close the desktop UI without stopping the Runner.
- Reopen the desktop app and reconnect.
- Query the same operation ID and confirm the Runner reports its actual state/result.

If the OS or user explicitly terminates the Runner, the UI must show disconnection. Do not claim that a process survives machine shutdown.

### 6. Measure and decide

Record on both Windows and Linux:

- Clean install/build success and duration.
- Cold launch time (process start to usable workbench).
- Idle memory after a consistent settling period.
- Basic editor interaction responsiveness.
- Runner reconnect result.
- Packaged artifact size and package smoke-test result.
- Native build prerequisites and any manual workarounds.

Use the same test folder, sample files, hardware class where possible, and measurement method. Report the machine details so the numbers are interpretable.

## Decision gates

**Continue with Theia** only if:

- Windows and Linux builds are repeatable.
- Workspace editing and external-change behavior are correct.
- The Runner is independently managed and validates requests itself.
- Reconnect works without losing the real operation state.
- The Breezy extension can be added without patching/forking Theia core.
- Resource measurements are acceptable for the intended audience.
- Exact licenses, notices, and transitive dependencies are inventoried.

**Stop or compare Tauri** if native builds are brittle, the integration requires invasive patches, resource use is unacceptable, or the Runner boundary cannot be kept independent.

A passing POC does not automatically approve Theia for release. It only earns a more complete architecture and licensing review.

## Current machine checklist for the first local session

Run these in Windows CMD and share the output if a check fails:

```cmd
git --version
node -v
npm -v
python --version
```

Do not install Theia globally or generate the POC until the toolchain and repo checkout are confirmed. The existing Vite prototype has lighter requirements and remains untouched.

## References

- [Build your own IDE/Tool](https://theia-ide.org/docs/composing_applications/) — generator workflow, generated workspace structure, Electron target, current Electron notes.
- [Extending/Adopting the Theia IDE](https://theia-ide.org/docs/blueprint_documentation/) — product branding and desktop packaging.
- [Theia extensions and plugins](https://theia-ide.org/docs/extensions/) — extension mechanisms and their boundaries.
- [Theia releases](https://theia-ide.org/releases/) — release cadence and compatibility information.

## Evidence status

This document is an execution plan informed by current official documentation. No Theia code has been generated, built, benchmarked, or tested on Windows/Linux yet. All acceptance results remain pending.
