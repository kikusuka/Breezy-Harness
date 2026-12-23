# Durable run coordination

The run coordinator binds the deterministic lifecycle rules in `src/core/run-lifecycle.ts` to the append-only journal in `packages/journal`.

## Guarantees

- Run creation and transitions are appended and fsynced before the new snapshot is exposed in memory.
- Journal records are replayed on coordinator creation. Illegal lifecycle transitions, duplicate run creation, or inconsistent creation snapshots fail closed.
- Concurrent calls through one coordinator are serialized.
- Existing lifecycle rules remain authoritative, including monotonic timestamps, evidence ID uniqueness, and the requirement for evidence before completion.
- A failed journal append does not advance the in-memory run snapshot.

## Event records

- `run.created`: contains the initial immutable run snapshot.
- `run.transitioned`: contains the run ID, requested next status, and transition options. Replay applies the same lifecycle function used during normal execution.

## Current limits

This is a single-process coordinator over the existing single-process journal. It does not provide multi-process locking, SQLite/WAL, authenticated IPC, OS-enforced execution isolation, external-operation reconciliation, or cryptographic signatures. The event hash chain detects accidental or unsophisticated modification but is not authenticated tamper-proof storage. The coordinator is not yet wired into the Theia desktop Runner or an agent provider.
