# Durable event journal

This module provides a local append-only event log for the Harness Core prototype.

## Contract

- Stores records under `.breezy/runtime/events.jsonl` in the selected workspace.
- Serializes concurrent appends within one process and fsyncs each accepted record.
- Uses monotonic sequence numbers and a SHA-256 hash chain to detect edits.
- Replays and verifies the complete journal on open.
- Discards only a torn, non-newline-terminated final write; malformed or checksum-invalid complete records fail closed.
- Bounds each payload to 1 MiB.

## Deliberate limits

This is not a multi-process database, encrypted store, tamper-proof audit service, or full crash-recovery coordinator. The hash chain detects changes but does not authenticate the file against an attacker who can rewrite the entire chain. SQLite/WAL, cross-process locking, schema migration, event compaction, secret redaction, and OS-level data protection remain separate production requirements. Do not store credentials or secret values in event payloads.

## Use

```ts
const journal = await createEventJournal(projectRoot);
await journal.append("run.created", { runId, configRevision });
await journal.close();
```
