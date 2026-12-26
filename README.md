# Breezy Harness

Breezy Harness is an agent-native development workspace built around a simple principle: **the developer owns the workspace; agents become capable collaborators inside it.**

The project combines a Theia desktop workspace, a durable mission runtime, a permission-enforced Runner, and configurable multi-agent execution. The desktop integration is an active prototype and should not yet be treated as a production security sandbox.

## Current capabilities

- Theia Electron desktop application with Home, Agents, Missions, Activity, and workspace Settings views.
- Multi-root local workspaces with project-scoped mission state.
- Model-backed missions using the exact selected, ready Theia model; no silent provider substitution.
- Bounded mission loops with durable lifecycle events, pause/resume/cancel, restart recovery, verification, and human review.
- Configurable mission teams: single or multiple agents, isolated or shared context, and sequential or parallel worker execution.
- Independent bounded worker loops with lead-only delegation, bounded task/concurrency limits, cancellation and pause propagation.
- Separate Runner process for workspace operations.
- Permission-enforced Runner gateway. Workspace reads follow project policy; writes and process execution require explicit approval under the current policy.
- Per-project audit/event journal and recovery handling for unresolved tool dispatches.
- Linux and Windows CI/package workflows.

## Important security and product boundaries

- The Runner is a restricted prototype, **not a production OS sandbox**. Do not use this build against untrusted workspaces.
- Agents operate within the selected local project root. Remote workspace roots are not currently supported.
- Model provider credentials remain managed by the configured Theia provider; the runtime does not silently substitute another model.
- Tool operations remain behind Core permission checks and approval gates. Developer Mode does not bypass them.
- Interrupted tool dispatches are treated as uncertain side effects and require reconciliation; they are not blindly replayed.
- Multi-agent missions are optional and bounded. Worker agents do not recursively delegate.
- Shared human collaboration rooms are under research in [Issue #40](https://github.com/kikusuka/Breezy-Harness/issues/40); they are not implemented yet.

## Repository layout

- `src/core/`: durable mission lifecycle, model adapters, mission-team scheduler, permission gateway integration, and tests.
- `packages/journal/`: append-only event journal.
- `experiments/runner-prototype/`: separate Runner process and transport.
- `experiments/theia-desktop-poc/`: Theia Electron application and Breezy extension.
- `docs/architecture/`: architecture proposals and design records.

## Run the React workspace prototype

The root Vite application is a separate UI prototype:

```bash
npm install
npm run dev
```

Production build and tests:

```bash
npm run build
npm test
```

## Theia desktop application

See [experiments/theia-desktop-poc/README.md](experiments/theia-desktop-poc/README.md) for the desktop build/package workflow and current integration boundaries. The Theia desktop app has its own Yarn-based build and packaging process.

## Principles

- Human control remains explicit.
- Agent activity is observable and interruptible.
- UI state reflects real state; no fabricated progress or success.
- Layout preferences never change permissions or execution settings.
- No silent provider substitution.
- Prefer a calm, useful default with meaningful customization.
- Local-first operation; network collaboration is opt-in.
- Windows and Linux are first-class targets.
