# Run coordinator

`RunCoordinator` is the Core-owned orchestration primitive for run lifecycle state. It serializes transitions per run, validates transitions through `run-lifecycle.ts`, and appends each event before publishing the new snapshot to readers.

Supported controls:
- create and start a run;
- pause, wait, and resume;
- record a developer redirect and return to the prior active control state;
- fail or cancel;
- complete only when execution/verification evidence is supplied.

The coordinator deliberately does not pretend to execute an agent. It can replay a verified journal through `restore()`, rebuilding snapshots and redirect history while checking sequence and per-run revision continuity. Restore is explicit and only allowed on a fresh instance; the journal implementation must provide its verified `snapshot()` records.

Replay restores recorded lifecycle state, not an in-flight model or Runner process. The desktop runtime must reconcile operation IDs and inspect Runner outcomes before resuming work. This coordinator does not yet provide that executor/reconciliation layer. A run must never be marked completed merely because the coordinator accepted a state transition; completion still requires evidence produced by the execution/verification layer.
