# V1 runtime integration: adaptive models and durable missions

## Model-adaptive harness

Breezy resolves the actual language model selected for each `@Breezy` chat request. A per-session model override takes precedence over the agent's default selection. The adapter passes the selected provider/model identity and only the input/output limits reported by that provider into Core.

Breezy does not infer capability from a model's name, parameter count, marketing tier, or assumed family. Task type and complexity are currently classified with conservative request-text heuristics; unknown cases default to analysis/medium.

Core derives a task-specific workflow from declared metadata and recorded outcomes:

- Low evidence or weak verified reliability: required decomposition, one tool call at a time, independent verification, and early escalation.
- Emerging evidence: recommended decomposition and bounded, conservative tool use.
- Established strong evidence on a simple task: fewer planning steps and a bounded increase in tool concurrency.
- High-complexity tasks remain decomposed regardless of model history.
- Explicit provider metadata saying tools are unsupported disables tool use. Unknown tool support stays at one call at a time.

The context target is 60% of a provider-declared input limit. It is currently an instruction to keep supplied context focused, not a hard token-counting or context-pruning mechanism. The provider's output limit is also included in the model-facing instructions.

## Calibration evidence

Model performance is isolated by provider, model, and task kind. Outcomes are appended to the project's hash-chained Core journal and replayed on startup. Each profile retains at most 100 recent samples.

A mission can contribute a successful verified sample only after:
1. The chat response has completed.
2. The run has entered `verifying`.
3. The user explicitly reviews the result and workspace changes.
4. Core durably records the run as `completed` with `review` evidence.
5. Core accepts the calibration sample only when its timestamp matches that durable review record.

Model self-reports and unreviewed responses are not calibration evidence. If the user does not review a result, it does not improve the model's reliability profile.

## Mission lifecycle

Mission definitions and chat/session recovery references live in the project-local `.breezy/missions.json`. Lifecycle snapshots and permission decisions live in the project-specific hash-chained journal under the user's Breezy data directory.

Starting a mission creates a durable run and hands it to Core's bounded `MissionAgentLoop`. The backend resolves the exact model ID selected in the Theia session; unavailable models fail closed rather than silently falling back. Model tool proposals return to Core as data. Core enforces turn/tool limits and routes every workspace operation through the permission-enforcing Runner gateway.

Workspace writes and diagnostic commands create a durable approval request and wait for a one-operation user decision. Writes are read back and compared with the requested content; diagnostic commands require exit code 0. File reads and directory listings record successful runtime evidence. The mission enters `verifying` only when the independent runtime verifier has evidence. The user must inspect the result and explicitly review it before Core records `completed`. A mission that asks for input pauses in `waiting` until the user answers. Cancellation aborts the model request and any pending approval.

On application restart, runs left in `running`, `waiting`, or `replanning` are moved to `paused`. Dispatch intents without a matching result are shown as uncertain and are never replayed automatically. The user inspects the workspace, records whether each interrupted operation took effect, and that recovery note is included in the next attempt. User, assistant, and successful tool messages are journaled and reconstructed in the Missions view for inspection after restart. The in-memory model execution itself is not rehydrated: continuing work starts a new attempt from the current workspace and explicit recovery notes, never by silently replaying an interrupted model/tool sequence.

## Workspace boundary

Every renderer-to-Core operation carries the URI of the workspace that initiated it. The backend compares that URI with the active Theia workspace before resolving a project runtime. A workspace switch requests a pause for running or waiting missions; the loop stops before its next tool dispatch, while an already-approved operation may finish. A late RPC from the old project is rejected rather than redirected to the newly active project.

The activity view receives sanitized event summaries from Core. It does not read or expose raw Runner request content.

## Current limitations

- Task classification and complexity estimation are heuristic, not a learned classifier.
- V1 execution is limited to one local project folder and one active mission model at a time. Multi-repository, multi-agent, and adaptive-layout controls are saved preferences only; they do not enable those execution modes yet.
- Context budgeting is advisory; hard context compaction/pruning remains future work.
- Theia 1.78 does not provide a universal explicit tool-capability flag for every provider/model. Unknown support is therefore treated conservatively.
- Runtime evidence proves that a Runner operation succeeded; it does not prove semantic correctness of the overall task. User review remains mandatory.
- Mission transcripts are reconstructed for inspection after restart, but the active model loop is not resumed in-place. Uncertain tool dispatches require explicit user reconciliation; no automatic replay is attempted.
- Approval requests left unanswered by a process restart are durably recorded as denied before the runtime accepts new work.
- Runner remains a restricted child-process prototype, not an OS-level sandbox. It permits fixed diagnostics, read-only Git inspection, and only declared package scripts named `test`, `build`, `typecheck`, `lint`, or `check`. Each process operation requires one-time user approval. Package scripts execute project code as the current OS user; arbitrary command strings, installs, shell chaining, and extra arguments remain disabled.
