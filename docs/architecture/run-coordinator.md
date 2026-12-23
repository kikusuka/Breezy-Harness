# Run coordinator

`RunCoordinator` is the Core-owned orchestration primitive for run lifecycle state. It serializes transitions per run, validates transitions through `run-lifecycle.ts`, and appends each event before publishing the new snapshot to readers.

Supported controls:
- create and start a run;
- pause, wait, and resume;
- record a developer redirect and return to the prior active control state;
- fail or cancel;
- complete only when execution/verification evidence is supplied.

The coordinator deliberately does not pretend to execute an agent. A desktop backend must connect a real AgentAdapter and Runner, supply a durable journal implementation, restore snapshots from persisted records on startup, and pass evidence produced by those systems. A run must never be marked completed merely because the coordinator accepted a state transition.
