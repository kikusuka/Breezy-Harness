# Developer Mode and configuration architecture

**Status:** Configuration core and first Theia settings controls implemented; broader Developer Mode remains in progress  
**Date:** 2026-12-22

## Product decision

Breezy has two presentation profiles over one application and one runtime:

- **Standard Mode** exposes the common workspace controls and sensible defaults.
- **Developer Mode** reveals the full customization surface: workspace topology, agents, models, swarms, execution, permissions, browser, MCP, memory, missions, automation, appearance, extensions and diagnostics.

Developer Mode is not a second application, a separate runtime, or an elevated trust level. It changes which settings are visible, not what the user or an agent is authorized to do.

## User-owned workspace topology

The user chooses how work is organized. Breezy must not enforce a fixed one-repository-per-workspace or one-agent-per-project policy.

The first configuration surface includes:
- One or multiple repositories in a workspace.
- One or multiple agents per project.
- Isolated or explicitly shared agent context.
- Adaptive layout on/off, with manual panel choices taking precedence.

Defaults are conservative and useful; every organization choice remains changeable by the user.

## Configuration layering

Resolve configuration in this order, with later layers taking precedence:

1. Built-in defaults.
2. User profile.
3. Workspace profile.
4. Project profile.

A project can override a user default without mutating the user's profile. Configuration is versioned and validated at load and write boundaries. Unknown keys and invalid values fail visibly; they are not silently accepted. Migrations must be explicit, deterministic and tested before a new schema version is shipped.

The executable contract in `packages/config/src/config.js` implements defaults, layered merge, strict validation, settings-visibility profiles, validated profile export and import preview. Import preview returns a change list and requires confirmation; it does not persist or apply imported settings. The module is pure and currently has no standalone persistence adapter.

The Theia extension registers native preferences for the initial settings:
- `breezy.mode` at user scope.
- Repository mode, agents per project, context sharing and adaptive layout at workspace scope.

The Breezy workspace view exposes these controls and persists them through Theia's PreferenceService. Standard Mode hides the advanced topology controls; Developer Mode reveals them. This is the first settings slice, not the complete Developer Mode center.

## Live changes and restart boundaries

Every setting must declare one of:
- **Live-safe:** applies to future operations immediately.
- **Next-operation:** applies when a new operation begins; in-flight operations keep their captured configuration revision.
- **Restart-required:** takes effect only after the owning subsystem is restarted, with a clear user-facing explanation.

Changing Standard/Developer Mode is live-safe and must not restart agents, discard project state, change model selection, or alter permissions. Newly created run snapshots now capture a non-negative `configRevision`; the durable configuration revision source and mission integration remain future work.

## Security and authority

- The central permission engine remains authoritative in both modes.
- Developer Mode cannot bypass approvals, sandbox boundaries, network policy, secret handling, budgets, or Runner validation.
- Settings visibility is not capability granting.
- A setting that broadens execution authority must use the same permission and approval flow as the corresponding operation.
- Agent-provided configuration changes are proposals; they cannot silently rewrite user/project policy.
- Never store credentials or secret values in exported profiles, project journals, logs, or ordinary configuration files.

A new Core operation executor evaluates the permission engine immediately before invoking its operation callback. It refuses default-deny and approval-required decisions. This gate is tested, but is not yet connected to the independent Runner process boundary; the Runner must independently validate trusted requests before any protected operation.

## Import and export

Profiles may be exported as versioned, non-secret configuration. Imports are validated and previewed before applying. Show the scope (user/workspace/project), changed keys, and restart requirements. Never import executable hooks or scripts as part of a settings profile.

## Acceptance criteria

1. Standard and Developer are two views over the same config and runtime.
2. Layer precedence is deterministic and covered by tests.
3. Invalid and unknown keys are rejected with actionable errors.
4. User repository/agent/context choices are preserved.
5. Mode switching does not alter permissions or in-flight operations.
6. Config revisions are captured by newly started operations.
7. Export validates against the allowlisted schema; import rejects unknown keys, bounds input size and returns a preview that requires explicit confirmation before any future persistence adapter applies it.
8. Windows and Linux desktop builds expose the same settings semantics.

## Not claimed yet

This change delivers a pure config foundation, preference-backed controls for the first four workspace choices, a tested Core authorization helper and config revision capture on run creation. It does not deliver the full settings center, durable config profile migrations or persistence, import/export UI or apply/confirmation workflow, complete live/restart metadata, persistent approval records, or Runner/Core IPC enforcement. Desktop packaging and launch with the updated Theia preference schema still require the current cross-platform workflow to pass.
