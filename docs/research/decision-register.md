# Breezy Harness decision and evidence register

This is the compact index to use before making architecture or product changes. The detailed narrative is in [research-archive.md](./research-archive.md).

**Last consolidated:** 2026-12-24

| Topic | Current position | Status | Evidence / source |
|---|---|---|---|
| Product identity | Agent-native development workspace; developer owns workspace | DECIDED | `README.md`, research archive |
| Desktop foundation | Theia + Electron; keep architecture and packaging gates visible | IMPLEMENTED / VALIDATION ONGOING | `docs/architecture/desktop-foundation-evaluation.md`, Theia POC |
| Old React/Vite UI | Interaction/design reference, not the desktop runtime or security boundary | DECIDED | `README.md`, `docs/design/workspace-experience.md` |
| Core/UI boundary | UI is a thin client; Core owns missions, permissions, state and evidence | DECIDED | Architecture documents |
| Runner | Independent process; validates scoped requests; prototype is not an OS sandbox | IMPLEMENTED / HARDENING REQUIRED | PR #28, `docs/architecture/runner-permission-gateway.md` |
| Permission model | Default-deny, resource-scoped, fresh approval for sensitive operations, audit before dispatch | IMPLEMENTED IN SLICES / INTEGRATION REQUIRED | PR #28, permission gateway |
| Run lifecycle | Deterministic state machine; completion requires evidence | IMPLEMENTED IN CORE | `src/core/run-lifecycle.ts`, run coordinator docs |
| Durable coordinator | Append before publish; replay and validate lifecycle | IMPLEMENTED / SINGLE-PROCESS LIMITS | `docs/architecture/durable-run-coordinator.md` |
| Mission loop | Bounded model → executor → independent verifier with pause/resume/redirect/cancel | OPEN DRAFT | PR #31 |
| Theia model integration | Resolve user's configured model through Theia registry; no hardcoded provider/fallback | DECIDED / NOT CONNECTED TO MISSIONS | `docs/architecture/breezy-agent-runtime-integration.md` |
| Crash recovery | Journal dispatch intent and result; uncertain operations are not auto-replayed | REQUIRED / NOT COMPLETE | PR #31 scope; issue #32 |
| Project topology | User-configurable multiple repositories, agents per project, isolated/shared context | DECIDED / FIRST SETTINGS SLICE IMPLEMENTED | `docs/architecture/developer-mode-and-configuration.md` |
| Developer Mode | Visibility profile over one runtime; never an elevated trust level | DECIDED / PARTIAL IMPLEMENTATION | Developer Mode architecture |
| Configuration layering | Defaults → user → workspace → project; strict validation | IMPLEMENTED IN CORE / PERSISTENCE INCOMPLETE | Developer Mode architecture |
| Languages | TypeScript primary; Rust for future execution/isolation; Python for ML/evaluation; SQL/SQLite persistence | DIRECTION AGREED | Research archive |
| Browser | Obscura v0.2.9 is experimental; retain replaceable BrowserAdapter and Chromium compatibility path | PROTOTYPE TESTED / NOT PRODUCT-INTEGRATED | `docs/research/obscura-browser-evaluation.md` |
| Visual direction | Cool, bright, restrained icy-blue; no generic dark-navy/AI-dashboard look | DECIDED | `docs/design/icy-visual-foundation.md` |
| Loop engineering | Bounded goal-oriented missions now; scheduling and always-on automation later | PROPOSED / FOUNDATIONS IN PROGRESS | Issue #32 |
| Project ontology | Evidence-grounded project knowledge map; model drafts descriptions, tools verify structure | PROPOSED | Issue #32 |
| AI security | Threat model instructions, data, tools, people, model and their trust crossings | REQUIRED RESEARCH / NOT AUDITED | Issue #32 |
| Skills and MCP | Versioned, scoped, permission-controlled integrations; no authority bypass | PROPOSED | Issue #32 |
| Sub-agents | Specialized, bounded workers with limited capabilities and independent review | PROPOSED | Issue #32 |
| Concurrent missions | Multiple missions in isolated workspaces/worktrees | AGREED FUTURE DIRECTION / NOT IMPLEMENTED | Issue #32 |
| Scheduled missions | Explicit schedules, budgets, permissions, monitoring and stop conditions | FUTURE | Issue #32 |

## Rejected or superseded directions

| Earlier direction / temptation | Current treatment | Reason |
|---|---|---|
| Treat the React/Vite prototype as the final IDE runtime | Superseded by Theia + Electron evaluation | Rebuilding editor/workbench infrastructure would distract from Harness Core; prototype remains a design reference |
| Let UI callbacks execute tools directly | Rejected | UI is not a security boundary |
| Let the model authorize its own tool calls | Rejected | Model output is untrusted; Core policy and Runner validation are authoritative |
| Silent provider fallback | Rejected | Hides failures and violates user control |
| Mark missions complete from model text alone | Rejected | Completion requires independently grounded evidence |
| Automatically replay an operation with uncertain crash outcome | Rejected | Could duplicate destructive/non-idempotent side effects |
| Fixed one-repository / one-agent workspace organization | Rejected | User explicitly owns and customizes topology |
| Full ontology, scheduler, or sub-agent system before V1 | Deferred | Would delay the core usable workflow |
| Assume Obscura is a complete Chromium replacement or sandbox | Rejected | Compatibility, persistence, SSRF, and isolation limits remain |
| Add languages/frameworks for novelty | Rejected | Each technology must own a justified boundary |

## Evidence rules

- A passing unit test proves only the behavior it exercises.
- A passing build proves compilation/packaging, not product workflow completeness.
- A browser fixture test does not prove arbitrary-site compatibility.
- A permission evaluator test does not prove OS-level isolation.
- A hash chain is not authenticated tamper-proof storage.
- A model-generated explanation is not verification evidence.
- A feature shown in UI is not implemented until it is connected to real runtime state.

## Session log entry template

Append one dated entry after each substantial work session:

```md
## YYYY-MM-DD — <short topic>

- **Research question:**
- **Sources inspected:**
- **Findings:**
- **Decision:** DECIDED / PROPOSED / REJECTED / UNKNOWN
- **Implementation changed:** paths, PR, commit (or "none")
- **Tests/evidence:** exact command or workflow and result
- **Open questions:**
- **Next action:**
```

Do not backfill missing historical conversations as if they were observed. If a session cannot be reconstructed from retained chat or repository evidence, label it as an archive gap.


## 10. Harness adapters

| Topic | Current position | Status | Evidence / source |
|---|---|---|---|
| Harness adapters | Future Breezy-specific LoRA/RL adaptation may improve model efficiency inside Breezy's own harness | RESEARCHED / DEFERRED UNTIL AFTER V1 | [harness-adapters.md](./harness-adapters.md); Hugging Face 2026-11-20 blog |
| Mission telemetry | Versioned, privacy-conscious tool/mission/verifier telemetry is a prerequisite for future adapter training | PROPOSED FOR CORE DESIGN | [harness-adapters.md](./harness-adapters.md) |
| Training safety | safeagents-style monitors can add defense-in-depth during training but never replace Core/Runner authority | PRINCIPLE AGREED | [harness-adapters.md](./harness-adapters.md) |
