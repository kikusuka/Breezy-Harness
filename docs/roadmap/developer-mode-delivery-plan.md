# Developer Mode delivery plan

## Phase 1 — Configuration foundation
- [x] Define Standard and Developer as visibility profiles over one runtime.
- [x] Define user → workspace → project precedence.
- [x] Define user-controlled repository and agent topology.
- [x] Add pure configuration merge and validation module.
- [x] Add unit coverage for precedence, invalid values and unsafe keys.
- [ ] Add persisted profile storage and schema migrations.
- [ ] Add configuration revision snapshots to mission/run creation.

## Phase 2 — Desktop settings surface
- [ ] Register Theia preferences for Standard/Developer mode and workspace topology.
- [ ] Build a native Breezy settings view with progressive disclosure.
- [ ] Add per-setting live-safe / next-operation / restart-required metadata.
- [ ] Ensure mode switching never changes permission state or interrupts runs.

## Phase 3 — Developer controls
- [ ] Model and provider adapters, routing policy and explicit fallback.
- [ ] Agent definitions, swarm limits and context-sharing controls.
- [ ] Runner execution policies and permission scopes.
- [ ] Browser profiles, MCP server registry and tool permissions.
- [ ] Memory, mission automation, budgets, diagnostics and extension controls.

## Phase 4 — Portability and safety
- [ ] Validated profile import/export with secret exclusion.
- [ ] Migration tests from every supported schema version.
- [ ] Permission-boundary tests proving Developer Mode cannot elevate authority.
- [ ] Windows/Linux packaged desktop acceptance tests.

A phase is not complete because its UI exists. Its settings must be persisted, validated, applied at the correct lifecycle boundary, and covered by tests.
