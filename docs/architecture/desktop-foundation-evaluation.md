# Desktop foundation evaluation

**Status:** Research recommendation; not an architecture lock  
**Date:** 2026-12-11  
**Scope:** Windows and Linux desktop-first development workspace

## Executive recommendation

Run a focused proof of concept on the **Eclipse Theia Platform** before committing to a desktop foundation.

Theia is currently the strongest fit for Breezy Harness because it is an IDE framework rather than only a desktop window wrapper. It provides an extensible workbench, frontend/backend extension points, editor and workspace infrastructure, and a path to a packaged Electron desktop product. That lets Breezy focus its engineering effort on the differentiating parts: Harness Core, the controlled Runner, agent orchestration, missions, evidence, recovery, and human-agent collaboration.

This is a recommendation to validate Theia, **not approval to adopt it unconditionally**. The proof of concept must pass the acceptance criteria below. If Theia's build/tooling cost or resource footprint is unacceptable, evaluate Tauri with a deliberately scoped IDE stack.

## What we inspected in the current repository

The merged `main` branch is a React 18 + TypeScript + Vite web prototype. Its editor contents, project tree, chat and terminal are illustrative; none are connected to the local filesystem, an agent runtime, or a process runner.

The current UI is useful as a design and interaction reference. It should not be mistaken for a desktop architecture. We should preserve the visual direction and validated interaction ideas, but avoid treating the current `App.tsx` shell as the foundation for filesystem, editor, terminal, or security behavior.

## Candidate comparison

| Candidate | What it gives us | Main cost / risk | Current assessment |
|---|---|---|---|
| **Eclipse Theia Platform + Electron** | IDE workbench, editor/workspace foundations, extensible frontend/backend, desktop packaging path, VS Code extension compatibility | Electron footprint; Node 24+ and native build prerequisites; EPL-2.0 / secondary GPL-with-Classpath-exception licensing needs review | **Best fit to validate first** |
| **Tauri 2 + React** | Small desktop runtime using OS webviews; Rust backend; explicit capability/permission model; can retain more of the current React UI | Not an IDE framework. Breezy would own more of the editor, language tooling, terminal, extension, and workbench integration | Strong fallback if footprint is decisive |
| **Electron + custom React workbench** | Familiar web stack and direct control; straightforward reuse of parts of current UI | We would build and maintain most IDE infrastructure ourselves; easy to underestimate scope | Not preferred over Theia |

### Why Theia leads

- Theia is explicitly designed for custom cloud and desktop IDEs, not just ordinary desktop apps.
- Its frontend and Node backend are separate processes with extension contribution points on both sides. That is a useful seam for UI integrations and local services.
- Its extension system supports custom commands, menus, widgets, perspectives, preferences, and backend contributions.
- Theia documents both a Yeoman-generated custom application path and a desktop product template. Its guidance recommends starting with the generator for a new application, then moving to the product template if needed.
- We can build Breezy's own workbench experience and keep the Harness runtime and security policy under Breezy's control.

### Costs we must not hide

- Current Theia development documentation requires **Node.js 24 or newer**, Python 3, and native build tooling. Linux Electron builds require a suitable C/C++ toolchain; Windows builds require compatible Visual Studio Build Tools. This is a material increase over the current Node 20 Vite CI setup.
- Theia's desktop product uses Electron, so we must measure startup time and memory on real Windows and Linux machines.
- The Theia Platform repository is licensed **EPL-2.0 OR GPL-2.0 WITH Classpath Exception**. The separate Theia IDE/Blueprint repository has an MIT license, but that does not make the underlying platform or every bundled dependency MIT. We must audit the exact dependency graph and notices before distribution.
- Theia is a trademark of the Eclipse Foundation. Breezy should have its own product identity and should not imply endorsement.
- Theia's backend is not a substitute for our durable Runner. The Runner must be an independently managed process so long-running work can survive the desktop UI closing or restarting.

## Proposed architecture boundary if Theia passes

- **Theia desktop shell:** workbench, editor, file explorer, terminal presentation, commands, keybindings, and custom Breezy views.
- **Breezy Harness Core:** project/session model, missions, scheduler, event history, permissions, budgets, checkpoints, and recovery.
- **Agent Runtime:** model/provider adapters, planning, tool selection, agent sessions, delegation and verification.
- **Independent Runner:** controlled filesystem and process execution, sandbox adapters, cancellation, output streaming, and operation reconciliation. It must not trust UI checks as its security boundary.
- **Local durable state:** SQLite/event store and project evidence, with secrets excluded from logs.
- **Extension boundary:** MCP and other integrations go through explicit capability and permission checks; no extension gets unrestricted process or filesystem access by default.

Theia should host the workbench, not own the product's core orchestration or security policy. The Runner should be independently lifecycle-managed rather than a child whose lifetime is tied to the UI window.

## Proof-of-concept acceptance criteria

Build a small throwaway or isolated prototype, not a wholesale migration:

1. **Custom identity:** replace the default welcome/product branding and add one Breezy-specific workbench view.
2. **Real workspace:** open a user-selected local folder, browse files, open/edit/save a text file, and detect an external file change.
3. **Process integration:** show a terminal and execute a harmless command through a controlled Runner boundary. The command must not be executed directly from an untrusted renderer callback.
4. **Agent seam:** demonstrate a mock Harness Core service communicating with a custom Theia frontend contribution. Do not build model routing or swarm orchestration in this POC.
5. **Desktop packaging:** produce a runnable development build and package smoke test for Windows and Linux.
6. **Resource measurement:** record cold startup, idle memory, and basic interaction responsiveness on both operating systems.
7. **Supply-chain review:** capture exact Theia version, dependency licenses, SBOM/notices, native build requirements, and any required patches.
8. **Recovery boundary:** close/reopen the UI while a separate test Runner process remains alive; prove the UI can reconnect and inspect its run state.

### Decision gate

Proceed with Theia only if:
- both Windows and Linux builds are repeatable in CI;
- local workspace editing and the Runner boundary work without weakening security;
- custom views and services can be integrated without invasive forks;
- measured resource use is acceptable for the target machines;
- licensing and redistribution obligations are understood.

If any hard requirement fails, compare Tauri against the same acceptance criteria rather than continuing by inertia.

## Immediate next steps

1. Generate a minimal Theia application using the documented custom-app path.
2. Add one Breezy workbench contribution and one local workspace interaction.
3. Stand up a tiny independent Runner spike with a narrow, allowlisted command API.
4. Test on Windows and Linux and record measurements.
5. Make the architecture decision from the results; do not migrate the current UI before this gate.

## Sources

- [Theia architecture overview](https://theia-ide.org/docs/architecture/)
- [Build your own IDE/tool](https://theia-ide.org/docs/composing_applications/)
- [Theia extension model](https://theia-ide.org/docs/extensions/)
- [Theia development prerequisites](https://eclipse-theia.github.io/theia/docs/next/documents/Developing.html)
- [Theia Platform repository and license](https://github.com/eclipse-theia/theia)
- [Theia IDE/Blueprint repository](https://github.com/eclipse-theia/theia-ide)
- [Tauri architecture](https://v2.tauri.app/concept/architecture/)
- [Tauri capabilities and security boundaries](https://v2.tauri.app/security/capabilities/)

## Evidence and uncertainty

This is a documentation- and repository-based evaluation, not a benchmark. No Theia proof of concept has been built yet, and no comparative startup or memory measurements have been collected. The recommendation is therefore provisional. License conclusions are a technical inventory, not legal advice; the exact pinned dependency graph must be reviewed before release.
