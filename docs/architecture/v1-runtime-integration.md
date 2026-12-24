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

Starting a mission creates a durable run, transitions it through planned/running, and sends the task to the actual `@Breezy` chat agent. When the response finishes, the run enters `verifying`; it is not silently marked complete. The user reviews the changes and explicitly confirms completion. Cancellation is routed to the chat request and recorded in Core.

On application restart, any run left in `running` is moved to `paused`. The Missions view can restore the saved chat session and resume from the current workspace state.

## Workspace boundary

Every renderer-to-Core operation carries the URI of the workspace that initiated it. The backend compares that URI with the active Theia workspace before resolving a project runtime. A workspace switch causes an in-flight chat request to be cancelled; a late RPC from the old project is rejected rather than redirected to the newly active project.

The activity view receives sanitized event summaries from Core. It does not read or expose raw Runner request content.

## Current limitations

- Task classification and complexity estimation are heuristic, not a learned classifier.
- Context budgeting is advisory; hard context compaction/pruning remains future work.
- Theia 1.78 does not provide a universal explicit tool-capability flag for every provider/model. Unknown support is therefore treated conservatively.
- Calibration currently uses explicit human review evidence. Automated test/build/runtime verification adapters can add stronger evidence later.
- Runner remains a restricted child-process prototype, not an OS-level sandbox.

## Integration status (V1 work branch)

The Core mission loop and the Theia Missions widget are **not yet connected**. The current widget still dispatches work through Theia `ChatService.sendRequest()` and updates lifecycle state through RPC. The bounded `MissionAgentLoop` remains a separate Core execution path; it must not be described as the desktop execution engine until the widget calls it.

The Core loop now supports an injected, application-owned `DurableRunCoordinator`, journals tool-dispatch intent before invoking a tool, and records uncertain outcomes when a dispatch fails. It transitions a successful model run to `verifying`; it does not complete the run automatically. Completion requires a separate explicit review record through `completeReview()`.

The desktop runtime exposes a dedicated `completeMissionReview()` RPC, and the widget uses it for the user review action. The runtime now owns pending one-time Runner approvals: it durably records a request before exposing it, the Missions view polls and presents approve-once/deny actions, and unanswered requests time out to denial. The old renderer-supplied `approved` flag and `window.confirm()` path have been removed. This approval improvement is not proof that the mission loop is wired into the desktop.

Remaining integration work includes:
- Bind Theia's backend `LanguageModelRegistry` and invoke the exact session-selected model through `LanguageModel.request()`, without fallback.
- Replace the widget's direct `ChatService.sendRequest()` mission execution with Core-owned `MissionAgentLoop` RPCs.
- Core mission-loop user/assistant messages and successful tool outputs are now journaled; the Missions view can inspect the recovered transcript after restart. Full loop rehydration and safe continuation are still missing. Unresolved tool dispatches must remain uncertain and must never be replayed automatically.
- Verify the new Core-owned, one-time approval broker end to end, including timeout, restart, workspace-switch, and audit-failure behavior.
- Add end-to-end desktop tests and run the integrated test suite before calling V1 complete.
