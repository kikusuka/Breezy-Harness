# Breezy Harness research archive

**Status:** Consolidated working archive  
**Created:** 2026-12-24  
**Scope:** Product research, architecture decisions, experiments, implementation evidence, and open questions for Breezy Harness.  
**Authority:** This archive consolidates the current repository, linked PRs/issues, and retained project-conversation context. It is not a verbatim export of every historical chat. Where original transcripts, measurements, or source evidence are unavailable, that limitation is stated rather than filled with guesses.

## 1. Product vision and non-negotiable principles

Breezy Harness is intended to be a serious, desktop-first, agent-native development workspace. The developer owns the workspace; agents are capable collaborators inside it.

The goal is not to make a chat UI that can occasionally edit files. The goal is a reliable harness that lets a configured model perform meaningful development work while the user can understand, control, interrupt, inspect, and verify that work.

Principles carried through the project:

1. **User authority:** the user owns workspace organization, model choice, permissions, and customization.
2. **Core owns authority:** model output is a proposal, never authorization. The UI is never the security boundary.
3. **Evidence over claims:** progress and completion must reflect actual operations and independently checkable evidence.
4. **Truthful UI:** no fabricated agent activity, tool results, model identity, runner health, or success states.
5. **Visible failure:** errors, uncertainty, unavailable capabilities, and interrupted work must be explicit.
6. **No silent provider substitution:** a failed or unavailable provider must not silently become another model.
7. **Cost-aware engineering:** prefer local/free options where practical; avoid unnecessary paid APIs and wasted CI runs.
8. **Customizability:** sensible defaults are acceptable, but users must be able to change workspace topology, agent count, context sharing, layouts, and future execution settings.
9. **Quality over feature count:** a capability is not complete because a screen or prototype exists.
10. **Cross-platform desktop:** Windows and Linux are first-class targets.

## 2. Product scope and definition of a usable V1

The agreed V1 is an actual working development harness, not a static prototype.

A user must be able to:

- Install and launch Breezy Harness on Windows and Linux.
- Open a real local project and browse, edit, and save files.
- Chat with a user-configured model through a real agent runtime.
- Let the agent inspect and modify project files through Core and Runner.
- Approve or deny sensitive operations with explicit, scoped approvals.
- Run goal-oriented missions and see truthful plans, tool activity, progress, changes, and results.
- Pause, redirect, resume, and cancel work.
- Verify completion using evidence from actual operations and checks.
- Restart the UI and recover run history safely without inventing success or repeating uncertain operations.
- Customize the workspace through Developer Mode without changing the underlying security authority.

A feature counts as complete only when it is connected to the real runtime, tested, and usable in the packaged desktop application. Mock screens, isolated unit tests, successful compilation, and prototypes are useful evidence but are not end-to-end completion.

Long-term capabilities such as full project ontology, scheduled autonomous missions, broad sub-agent orchestration, and multi-mission concurrency should not delay the core V1 workflow.

## 3. Architecture decisions and boundaries

### 3.1 Desktop foundation: Theia + Electron

**Decision:** Theia + Electron became the leading desktop foundation after a documented evaluation and proof-of-concept work. This replaced the earlier assumption that the React/Vite prototype itself should become the desktop product.

Why Theia:
- It provides an IDE workbench, editor/workspace infrastructure, extension points, frontend/backend separation, and Electron packaging.
- It avoids rebuilding an entire IDE and lets Breezy focus on its differentiating runtime, permissions, missions, and collaboration model.
- It supports custom workbench views and native integration.

Alternatives considered:
- **Tauri 2 + React:** attractive for smaller footprint and Rust backend, but Breezy would own more IDE infrastructure.
- **Electron + custom React workbench:** familiar and flexible, but recreates editor, language tooling, terminal, and workbench capabilities.
- **Theia + Electron:** strongest candidate to validate first, with footprint, build tooling, licensing, and dependency costs explicitly acknowledged.

The original evaluation was provisional; it required Windows/Linux builds, real workspace editing, Runner boundary validation, resource measurement, and license review. Later repository work produced a Theia POC and extension. Keep the exact pinned Theia version and transitive license inventory under review before distribution.

Reference: `docs/architecture/desktop-foundation-evaluation.md`; `docs/architecture/theia-poc-execution-plan.md`.

### 3.2 Layered runtime

The intended responsibility split is:

- **Theia desktop shell:** editor, explorer, terminal presentation, menus, widgets, commands, and settings UI.
- **Harness Core:** projects, sessions, mission lifecycle, permissions, budgets, event history, checkpoints, and recovery.
- **Agent Runtime / AgentAdapter:** model integration, planning, context assembly, tool-call proposals, delegation, and verification orchestration.
- **Permission Gateway:** authoritative capability/resource checks immediately before protected operations.
- **Independent Runner:** controlled filesystem and process operations, request validation, cancellation, output limits, and operation state.
- **Persistence:** durable run state, append-only event journal, configuration profiles, evidence, and project-local data.
- **Integrations:** MCP and browser adapters behind explicit capabilities and permission checks.

The UI must not directly spawn the Runner, execute shell commands, or bypass Core. The model may ask to use a tool; Core authorizes or denies it; Runner independently validates the trusted request.

### 3.3 Core → permission gateway → Runner

The mandatory path for tool effects is:

`Model proposal → Core policy evaluation → explicit approval if required → audited dispatch → Runner validation → operation result → evidence`

Key rules:
- Default deny.
- Resource-scoped capabilities.
- Approval is one-operation unless a future explicit grant system is designed and tested.
- Audit persistence must succeed before dispatch.
- Runner validates requests independently; UI checks alone are insufficient.
- Do not expose raw Runner transport to model tools or renderer code.
- Reject unsupported workspace types rather than guessing which filesystem root is trusted.
- A permission evaluator is not an OS sandbox.

Reference: `docs/architecture/runner-permission-gateway.md`.

### 3.4 Durable run lifecycle and journal

The Core lifecycle defines states including created, planned, running, paused, waiting, replanning, verifying, completed, failed, and cancelled. Completion requires evidence and valid transitions.

The durable coordinator:
- Appends and fsyncs creation/transitions before publishing the new in-memory snapshot.
- Replays journal events on startup.
- Validates transitions during replay.
- Serializes concurrent operations through one coordinator.
- Fails closed if journal persistence fails.

Known limits in the documented implementation:
- Single-process coordination/journal assumptions.
- No multi-process locking or SQLite/WAL guarantee yet.
- Hash chaining detects certain modifications but is not authenticated tamper-proof storage.
- Does not by itself recover model transcripts or external tool operations.

Reference: `docs/architecture/run-coordinator.md`; `docs/architecture/durable-run-coordinator.md`.

### 3.5 Mission loop

The bounded mission engine in PR #31 adds a Core loop around:
- A model adapter returning tool calls, final output, or a request for user input.
- A supplied tool executor.
- An independent verifier.
- Turn/tool/message limits.
- Pause, resume, redirect, cancellation, and waiting-for-input states.
- Durable lifecycle/progress events.
- Fail-closed completion when the verifier returns no evidence.

The loop delegates tool effects to its executor; the executor must enforce the Core permission boundary. The engine is not considered integrated until Theia's configured model and Missions UI use it.

Critical missing recovery behavior: the current loop does not restore an in-flight model transcript and exact tool dispatch state after a desktop crash. The required design is to journal intent before dispatch and result after dispatch. If a dispatch began but no result is durable after restart, mark it **uncertain** and require reconciliation or human intervention. Never automatically replay a potentially non-idempotent operation.

### 3.6 Model integration

Theia AI is the initial model/chat integration layer. Theia's language-model registry should resolve the user's configured model for the Breezy agent and purpose. Do not hardcode a provider or silently substitute one.

Provider direction:
- Ollama is an option for local inference without per-request hosted API charges (hardware/electricity still cost).
- Hosted providers may be optional and user-configured.
- No bundled API keys.
- Credentials must stay in supported credential storage, never in workspace files, mission records, journals, exports, or source control.

Model capabilities differ. Future orchestration should adapt context budgets, tool complexity, and delegation to actual model capabilities rather than assume every model supports the same context length, tool calling, or reliability.

Reference: `docs/architecture/breezy-agent-runtime-integration.md`.

## 4. Technology choices

Current intended language/tool roles:

| Technology | Intended responsibility | Status |
|---|---|---|
| TypeScript | Core, UI integration, orchestration, permissions, adapters | Primary implementation language |
| Rust | Future Runner/execution engine, isolation, process supervision, performance-sensitive native work | Strategic addition; not a reason to rewrite working TypeScript |
| Python | ML, embeddings, analysis, evaluation, data/research tooling | Required specialist language |
| SQL / SQLite | Local durable state, event persistence, project metadata | Persistence direction; full production store still requires implementation |
| React, HTML, CSS | UI components and visual layer where appropriate | Used in prototype and extension surfaces |
| Theia + Electron | Desktop IDE/workbench foundation | Current desktop foundation |
| Swift / SwiftUI | Possible future native Apple application | Not V1 |
| Kotlin / Compose | Possible future Android application | Not V1 |
| C++ | Only if a later specialized performance/graphics need justifies it | Not currently needed |

Do not introduce Rust, Python, or another language merely for novelty. Each must own a well-defined boundary and be justified by operational benefits.

## 5. Context, memory, and project intelligence

The intended harness needs more than a chat transcript. Context management should:
- Select relevant files and symbols rather than dump the entire repository.
- Respect model context limits and explicit token budgets.
- Include relevant errors, test output, project instructions, and prior mission state.
- Keep temporary mission context separate from durable project knowledge and user preferences.
- Track provenance and freshness for retrieved facts.

### Project ontology / knowledge map

A research idea from the Auto Ontology video: build a semantic project knowledge layer between a repository and the agent.

Potential map:
- Modules and responsibilities.
- Dependencies and import relationships.
- Interfaces and data contracts.
- Tests and which behavior they validate.
- Build/test/run commands.
- Configuration and security-sensitive areas.
- Architectural decisions and their evidence.
- Ownership or change impact where known.

The model may draft descriptions, but deterministic repository inspection should ground file paths, imports, symbols, and test references. Label inferred or unverified descriptions. The map is a guide, not a guarantee; it must be refreshable and must not silently turn guesses into facts.

This is a follow-on differentiator, not a V1 blocker.

## 6. Permissions and AI security research

The shared AI security course introduced a useful five-domain threat model:

1. **Instructions:** system prompts, user requests, project instructions, skills.
2. **Data:** source files, docs, retrieved content, memory, tool output.
3. **Tools:** filesystem, terminal, browser, MCP, Git, external services.
4. **People:** user, collaborators, maintainers, reviewers.
5. **Model:** configured model, provider, model-generated output.

The important risks occur at trust boundaries between these domains.

Threat families to test:
- Prompt injection embedded in workspace files, documentation, web pages, and MCP results.
- Data poisoning and malicious repository content.
- Supply-chain compromise in dependencies, extensions, skills, browser binaries, and MCP servers.
- Secret leakage through model context, logs, events, screenshots, exports, and tool output.
- Agent abuse: excessive privileges, unsafe command construction, unauthorized writes, and tool chaining.
- Confidently incorrect model output and false claims of successful work.
- Unsafe restart recovery and duplicate execution.
- Browser SSRF, local network access, cross-origin/session exposure, and profile credential handling.

Defensive requirements:
- Threat-model every new integration and trust crossing.
- Treat retrieved content and tool results as untrusted data, not instructions.
- Keep secrets out of ordinary logs and model context unless explicitly needed and safely scoped.
- Use structured executable/argument inputs, not shell-string concatenation.
- Validate permissions at the operation boundary.
- Keep an auditable record of approvals and dispatches.
- Verify outcomes independently.
- Add red-team tests, incident logging/monitoring, and recovery procedures before broad release.

The video was educational input, not evidence that Breezy has passed a security audit. A full threat model and attack test corpus remain required.

## 7. Loop engineering and autonomous workflows

Research from the loop-engineering video: shift from repeated user prompting to goal-oriented loops that plan, act, inspect, verify, and continue under bounded conditions.

Useful concepts:
- Scheduled automations.
- Independent workspaces.
- Customizable skills.
- Connectors/MCP.
- Sub-agents.
- Durable state and memory.

PAUL was presented as a human-led Plan/Apply/Unify/Loop orchestration pattern. Hermes was presented as a scheduled, self-running loop that acts, verifies, and reports through messaging platforms. These are inspiration and comparison points, not selected Breezy dependencies or validated implementation choices.

Breezy's design constraints:
- A mission needs a goal, success criteria, budgets, permissions, and stop conditions.
- Every iteration must inspect actual results and update the plan.
- The system must stop when blocked, uncertain, out of budget, cancelled, or unable to verify.
- Scheduled work requires explicit user configuration and scoped authority.
- Background autonomy must not mean unrestricted access or silent execution.

### Concurrent missions and isolated workspaces

The product owner agreed that Breezy should eventually support multiple independent missions at once, each in its own isolated workspace/worktree.

This is a long-term direction, not a claim of current support. Before enabling it, design:
- Isolation boundaries and workspace ownership.
- Shared versus private context.
- File-change conflict handling and merge/review flow.
- Resource budgets and concurrency limits.
- Per-mission permission scopes.
- Cancellation and crash recovery.
- Cross-mission data leakage protections.

## 8. Skills, MCP, and sub-agents

These are planned extensibility capabilities:
- Skills should be versioned, inspectable, and carry trust metadata. A skill must not grant authority.
- MCP connectors should be individually registered, scoped, permissioned, and audited. A connector cannot bypass Core.
- Sub-agents should receive narrow tasks and limited capabilities, with independent evidence/review where useful.
- Delegation must have explicit limits for depth, concurrency, tokens/cost, tools, and time.
- A sub-agent's output is untrusted until checked; the orchestrator remains responsible for final verification.

No broad MCP marketplace, autonomous swarm, or unrestricted sub-agent system is required to finish V1.

## 9. Browser research: Obscura

The repository contains a detailed evaluation of Obscura as a possible agent-first browser backend.

Current evidence recorded in `docs/research/obscura-browser-evaluation.md`:
- Pinned Obscura v0.2.9 official x86-64 archives were checksum-verified.
- MCP smoke tests passed on Ubuntu and Windows for initialize, tool listing, deterministic navigation, fill, click, snapshot, and PNG screenshot validation.
- A loopback SSRF negative test passed on Windows and Linux for the tested path; the fixture received zero requests.
- These tests do **not** prove arbitrary website compatibility, login reliability, persistent storage correctness, comprehensive SSRF resistance, isolation, or production readiness.

Important caveats:
- Obscura executes untrusted page JavaScript in V8; it is not a security boundary by itself.
- Persistent cookies/localStorage require strict profile protection; IndexedDB/sessionStorage semantics are limited.
- One CDP connection has concurrency/resource trade-offs; do not equate one agent with unlimited browser sessions.
- Render-enabled and no-render builds have different capabilities and footprints.
- Keep Chromium as a compatibility/visual-QA fallback behind a BrowserAdapter if tests justify it.
- Do not enable private-network access globally; any local preview access must be a narrowly scoped explicit exception.
- Re-run benchmarks against the exact pinned release before relying on upstream performance claims.

The current result is a promising experimental adapter candidate, not production integration.

## 10. UI and interaction research

The workspace experience is a unified IDE/chat environment, not two separate apps.

Interaction principles:
- Compact navigation and stable project identity.
- Central editor/chat/browser/review surfaces.
- Resizable/collapsible explorer and agent collaborator panel.
- Integrated terminal backed by Runner.
- Agent overview for current mission, phase, next action, blockers, approvals, and evidence.
- Inspection view for actual tool calls, commands, files touched, outputs, retries, decisions, and verification.
- Pause, stop, redirect, inspect changes, and take over must be easy to reach.
- Manual layout choices override adaptive suggestions.
- Layout changes never change permissions or execution policy.
- User chooses repository topology and agents per project; do not impose one-repository/one-agent rules.

### Visual direction

The earlier design exploration used a warm "creamy and dreamy" palette. The current agreed direction is a cleaner, cooler **icy-blue** identity: bright, fresh, readable, and restrained.

Avoid:
- Generic dark-navy dashboards.
- Neon/glow effects and glassmorphism.
- Toy-like pastels or childish styling.
- Emoji as interface icons.
- Decorative status indicators or fake activity.

Blue should be an accent for identity, actions, focus, and selection, not a full-screen wash. Respect user-selected dark/high-contrast themes and use semantic theme tokens. Verify keyboard focus, contrast, reduced motion, scaling, and responsive layouts.

References: `docs/design/workspace-experience.md` (earlier exploration); `docs/design/icy-visual-foundation.md` (current direction).

## 11. Research inputs captured from the user's videos

These are summarized notes supplied by the project owner on 2026-12-24. They are not independently verified claims about the referenced products.

### Video A — Loop engineering
- Argues for goal-oriented recursive loops rather than repeated turn-by-turn prompting.
- Lists scheduled automation, independent workspaces, skills, connectors, sub-agents, and state/memory.
- Mentions PAUL (Plan, Apply, Unify, Loop) and Hermes-style scheduled execution.
- Breezy application: bounded missions, safe autonomy, scheduling later, isolated concurrent workspaces, and durable state.

### Video B — AI security threat modeling
- Uses instructions, data, tools, people, and model as five system domains.
- Identifies trust-boundary crossings as key points for threat analysis.
- Covers prompt injection, poisoning, supply chain, leakage, and agent abuse.
- Emphasizes logging, monitoring, red teaming, incident response, vendor scrutiny, and planning for confidently wrong output.
- Breezy application: explicit threat model, trust-boundary tests, permission enforcement, evidence verification, and recovery safety.

### Video C — NVIDIA Auto Ontology
- Describes automated drafting of a semantic map from database metadata/schema/query history, with human certification.
- Uses ontology as a knowledge layer for agents to improve definitions, joins, and SQL grounding.
- Notes that model-generated SQL can still be wrong and that ontology is not a guarantee.
- Breezy application: project ontology/knowledge map grounded in actual repository structure and tests, with human review and confidence/provenance labels.

## 12. Research and implementation chronology recovered so far

This chronology is based on repository documents, PR metadata, and retained project context. It is not a complete transcript timeline.

- **2026-12-09 onward:** Breezy Harness repository established. Early work explored the workspace shell, architecture, and MVP direction.
- **2026-12-11:** Desktop foundation evaluation recommended a Theia + Electron proof of concept, with Tauri as a fallback and explicit build/resource/license gates. A separate Theia POC execution plan was written.
- **2026-12-14:** Workspace information architecture and the earlier warm visual direction were documented. The UI/Core boundary and no-fake-activity principle were made explicit.
- **2026-12-19 onward:** The user emphasized preserving customization and user choice, including configurable repository organization and multiple agents/context arrangements. These choices are reflected in Developer Mode architecture.
- **2026-12-22:** Developer Mode configuration foundation, layered configuration, validation, profile import preview/export, Theia settings, and related tests were documented/implemented. Obscura v0.2.9 browser smoke tests and loopback SSRF negative tests passed on Windows/Linux. MVP scorecard explicitly stated there was not yet an end-to-end agent workflow.
- **2026-12-23/24:** Core/Runner/Theia integration advanced. PR #28 merged. PR #31 added the bounded mission loop and passed its latest recorded CI run, but remains a draft and unmerged. Further inspection identified missing Theia model/UI integration and crash recovery.
- **2026-12-24:** User-provided video notes expanded the future direction around loop engineering, security threat modeling, project ontology, and concurrent isolated missions. These were captured in GitHub issue #32.

## 13. Repository milestones and evidence

### Merged
- **PR #28 — Connect Theia workspace tools through Core and Runner**  
  https://github.com/kikusuka/Breezy-Harness/pull/28  
  Merged. Adds Theia backend RPC boundary, shared Core permission gateway and Runner process host, list/read/write workspace tools, per-write confirmation, hash-chained audit records, and restricted Runner behavior. The PR explicitly says Runner remains a restricted prototype, not an OS sandbox.

### Open / not merged
- **PR #31 — Add bounded durable mission execution loop**  
  https://github.com/kikusuka/Breezy-Harness/pull/31  
  Open draft. Adds bounded model → tool executor → independent verifier loop, lifecycle/progress events, pause/resume/redirect/input wait/cancel, limits, and fail-closed completion. It does not yet connect the Theia Missions UI or configured Theia language model and does not restore in-flight model transcript after a crash.

### Research direction issue
- **Issue #32 — Architecture notes: loop engineering, security, and project intelligence**  
  https://github.com/kikusuka/Breezy-Harness/issues/32  
  Open. Tracks V1 integration/security/recovery priorities and follow-on ontology, skills, scheduled missions, concurrent isolated missions, sub-agents, and MCP.

### Other existing research/design documents
- `docs/architecture/desktop-foundation-evaluation.md`
- `docs/architecture/theia-poc-execution-plan.md`
- `docs/architecture/breezy-agent-runtime-integration.md`
- `docs/architecture/runner-permission-gateway.md`
- `docs/architecture/run-coordinator.md`
- `docs/architecture/durable-run-coordinator.md`
- `docs/architecture/developer-mode-and-configuration.md`
- `docs/research/obscura-browser-evaluation.md`
- `docs/design/workspace-experience.md`
- `docs/design/icy-visual-foundation.md`
- `docs/roadmap/mvp-delivery-scorecard.md`
- `docs/roadmap/developer-mode-delivery-plan.md`
- `docs/release/desktop-testing-checklist.md`

## 14. Current V1 blockers

Do not call V1 complete until these are solved and tested:

1. Connect the Core mission loop to Theia's configured language-model registry.
2. Add a typed, versioned mission RPC boundary between Theia frontend and backend/Core.
3. Connect Missions UI to real start/list/get/pause/resume/redirect/cancel operations.
4. Route every tool effect through the existing Core permission gateway and independent Runner.
5. Journal tool dispatch intent before execution and durable results afterward.
6. Recover mission history after restart; classify unresolved dispatches as uncertain and do not replay automatically.
7. Implement a real verifier that produces evidence from actual tests/builds/review/readback, not model assertions.
8. Connect Activity UI to actual mission events and evidence.
9. Validate Core/extension packaging and dependency boundaries.
10. Complete end-to-end Windows/Linux packaged tests, including denial, cancellation, interruption, restart, uncertain operations, and verification failure.
11. Harden Runner with OS-enforced isolation, robust path/symlink race handling, process-tree cleanup, authenticated IPC, and recovery/reconciliation.
12. Audit dependency licenses/notices and security boundaries before distribution.

## 15. Research gaps and confidence labels

The following items are **not fully recovered** from the currently available repository and retained context. Do not assume they were researched or decided:

- A complete word-for-word transcript of every Breezy conversation.
- Every paper, blog, repository, benchmark, or alternative ever discussed in earlier chats.
- Detailed comparative measurements for Theia vs Tauri vs custom Electron on the user's hardware.
- Full dependency-level license/SBOM sign-off.
- A complete, formal threat model with risk ratings and attack test results.
- A production-grade SQLite persistence/recovery design and crash-injection test results.
- Full model/provider benchmark data and capability matrix.
- Full project ontology design, schema, refresh algorithm, and validation strategy.
- Production multi-agent concurrency/isolation measurements.
- Complete Obscura site-compatibility, persistence, SSRF, and security corpus.
- A full transcript archive or original source videos.

Use these labels in future updates:
- **DECIDED:** explicitly agreed product/architecture choice.
- **IMPLEMENTED:** code exists; cite path/commit/PR.
- **TESTED:** a reproducible test passed; cite workflow/test evidence.
- **PROPOSED:** promising idea, not committed.
- **REJECTED:** explicitly ruled out, with reason recorded.
- **UNKNOWN:** evidence is missing or incomplete.
- **SUPERSEDED:** an earlier direction replaced by a later decision.

## 16. How to maintain this archive

At the end of every substantive Breezy session:

1. Update this archive only with durable findings and decisions.
2. Record the source: conversation date, issue, PR, commit, document, test, or external reference.
3. Update implementation status separately from research status.
4. Preserve rejected alternatives and the reason for rejection.
5. Mark uncertainty rather than guessing.
6. Add a dated session entry when a meaningful research or engineering session ends.
7. Keep issue #32 as the living future-direction checklist; this archive is the broader research record.
8. Before starting a new architecture investigation, search this archive and linked documents first.

The archive should reduce repeated research, not freeze the architecture. New evidence can supersede an old decision, but the old decision and its rationale should remain visible.


## 17. Harness adapters and harness-specific model adaptation (2026-12-24)

A new research note evaluates Hugging Face's RL-trained LoRA harness adapters. The central hypothesis is that a model can be more accurate and token/tool efficient when adapted inside the actual agent harness and task distribution it will use. Base model weights remain frozen; a small LoRA is trained against real harness trajectories.

Hugging Face reported Qwen3.8-27B adapters for Pi, OpenCode and Hermes, including improvements on Terminal-Bench 2.1 and SWE-bench Pro. The results are author-reported and task/harness-specific; cross-harness comparisons are confounded by differences such as context compaction. Out-of-distribution AutomationBench results were close to base and did not establish general transfer. The authors also noted possible reasoning leakage in non-thinking trajectories and stressed verifier quality.

**Breezy conclusion:** pursue a Breezy-specific adapter only after V1, stable tool/mission protocols, real privacy-conscious telemetry, deterministic tasks, and strong independent verifiers exist. Do not assume adapters trained for Pi/OpenCode/Hermes are optimized for Breezy. Training-time safeagents is defense-in-depth, not a replacement for Core permissions or Runner validation.

Detailed analysis, metrics, caveats, staged experiment plan, safety constraints, and source links: [harness-adapters.md](./harness-adapters.md).
