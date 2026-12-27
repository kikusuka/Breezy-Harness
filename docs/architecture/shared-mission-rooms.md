# Shared Mission Rooms: Architecture Proposal

Status: research proposal for Issue #40  
Target: Breezy Harness desktop runtime (Theia)  
Decision: build an optional, host-authoritative collaboration layer around existing missions. Do not turn the mission scheduler into a network service.

## 1. Executive recommendation

Start with a **single-host, self-hosted room server embedded in the desktop runtime**. The machine running the mission remains the authority for the workspace, model, Runner, permissions, approvals, and durable mission journal. Guests connect to a room over an authenticated real-time channel and receive a filtered stream of mission events.

This is deliberately not a shared filesystem and not a distributed agent runtime. It is a collaboration surface around one existing mission.

- Local-only operation remains the default; collaboration is opt-in per mission.
- The room server binds to loopback by default. LAN or remote exposure requires an explicit owner action and secure transport.
- No mandatory hosted relay, paid API, external database, or account system is required for the first MVP.
- A later optional relay can help peers connect through NAT, but it must not become the authority for mission execution or workspace access.

## 2. What exists today

The merged runtime already provides useful foundations:

- `createBreezyDesktopRuntime` validates a trusted absolute workspace root and derives a project identity.
- A per-project append-only event journal is stored below `~/.breezy-harness/projects/<projectId>`.
- A durable run coordinator tracks mission lifecycle and recovers active runs as paused after process restart.
- `MissionAgentLoop` bounds model turns/tool calls, persists mission events, supports pause/resume/cancel, and refuses to blindly replay uncertain tool dispatches.
- The Runner is a separate process. Filesystem writes and process execution pass through a permission-enforced gateway; writes and commands require explicit approval under current policy.
- Theia exposes mission controls and a bounded mission-team scheduler. Delegated workers have independent loops, but share the parent mission's host authority and cancellation/pause boundaries.

These are the right boundaries to preserve. The existing event journal is a natural source for room updates, but it is currently a local persistence mechanism—not a network protocol or multi-user authorization system.

## 3. Proposed architecture

```text
Theia desktop (host)
  Mission UI
      | local RPC
  Collaboration Room Manager
      | authenticated room protocol
  Room Session / Event Filter
      | subscribe + authorized commands
  Existing Core Runtime
      | mission lifecycle / event journal
  MissionAgentLoop + mission team
      |
  Permission-enforced Runner Gateway
      |
  Separate Runner process -> selected local project root

Guest browser / second desktop
  Room UI -> HTTPS + WebSocket -> host Room Session
```

### Authority rule

**The host is the only execution authority.** Guests never receive Runner credentials, model provider credentials, filesystem handles, terminal access, raw environment variables, or direct access to the local journal.

The collaboration layer may request a small set of typed actions from Core. Core revalidates the room role, mission state, and current permission policy before acting. Existing Runner approvals remain mandatory; a room role must never grant an execution permission.

### Components

1. **Room Manager (desktop runtime):** creates/closes rooms, issues/revokes invitations, manages participant roles and subscriptions.
2. **Room Store:** persists room metadata, hashed invitation-token records, membership/role changes, and a room event cursor. It does not duplicate workspace files.
3. **Room Gateway:** HTTPS/WebSocket endpoint, origin checks, authentication, schema validation, rate limits, heartbeat and reconnect handling.
4. **Event Projector:** converts internal journal records into a safe, versioned public event schema. It redacts secrets, local absolute paths, raw tool arguments, and unfiltered terminal output.
5. **Command Router:** accepts only typed collaboration commands (comment, instruction, request review, owner approval/rejection). It cannot call arbitrary tools.
6. **Room Client:** a Theia view first; a read-only browser guest view can follow. Both render only events actually received.

## 4. Session and state model

A room is attached to exactly one existing mission run and one selected project context.

Room states:
- `creating` -> `active` -> `closing` -> `closed`
- `revoked` invitations cannot be used again.
- A room becomes read-only if its mission is terminal or the host disconnects. The UI must show this as a real state, not simulate continued activity.

Use the existing append-only journal as the source of truth for mission state. Add a separate room event stream with monotonically increasing per-room sequence numbers:

- `room.created`
- `room.invite.created`, `room.invite.revoked`, `room.invite.used`
- `room.participant.joined`, `room.participant.left`, `room.role.changed`
- `room.mission.event` (safe projected event only)
- `room.comment.added`
- `room.instruction.submitted`
- `room.review.requested`, `room.review.resolved`
- `room.closed`

Every event has `roomId`, `sequence`, `schemaVersion`, `occurredAt`, `actorId`, and typed payload. Do not expose internal journal records wholesale.

On join, send a bounded snapshot (mission status, participants, recent safe activity, current review item) plus the latest sequence. Then stream later events. On reconnect, client sends its last acknowledged sequence; server replays retained events after that cursor. If the cursor predates retention, send a fresh snapshot and explicitly mark the activity gap.

Room events are durable before broadcast. A disconnected participant must not block mission execution. Slow clients are disconnected and can replay on reconnect.

## 5. Roles and permissions

Minimum roles:

| Capability | Owner | Collaborator | Observer |
|---|---:|---:|---:|
| View safe mission activity | Yes | Yes | Yes |
| Add comments | Yes | Yes | No |
| Submit instructions | Yes | If enabled by owner | No |
| Request review | Yes | Yes | No |
| Approve/reject Runner action | Yes | No | No |
| Pause/resume/cancel mission | Yes | No | No |
| Change room roles / revoke links | Yes | No | No |
| Access files, terminal, secrets, model credentials | Through local app + existing policy only | No | No |

For MVP, approvals and mission lifecycle controls stay owner-only. Collaborators can submit instructions, but instructions are queued as suggestions for the lead agent and are not injected into a running model request mid-flight. The owner can accept, reject, or edit them. This avoids conflicting concurrent prompts and makes the human decision explicit.

Later, the owner may opt into collaborator pause/resume or per-action approval delegation, but that requires separate threat analysis and tests.

## 6. Invitation security and network exposure

Invitation links are bearer credentials. Treat them as secrets.

- Generate high-entropy random tokens; store only a cryptographic hash.
- Scope each token to one room, role, expiry, and optional maximum-use count.
- Support immediate revocation; revoke all invitations when a room closes.
- Exchange the token once for a short-lived session credential; do not put it in analytics, logs, referrers, or error reports.
- Use constant-time token comparison, strict origin checks, rate limiting, bounded payloads, and per-session command quotas.
- Never expose the service on a public interface by default. Default bind is `127.0.0.1`.
- LAN/remote sharing requires explicit opt-in and HTTPS/WSS. Reject plaintext remote connections.
- Do not implement public unauthenticated room discovery.
- Redact secrets and sensitive output before event projection. Default to metadata and concise summaries, not raw terminal output or complete file contents.
- Room access does not imply access to the host's project or machine. The host remains responsible for the security of any network exposure.

A link-only guest flow is acceptable for an MVP, but a forwarded link can be used by anyone who obtains it until expiry/revocation. The UI must communicate this clearly. A later account-backed identity option can strengthen attribution without being required for local-first use.

## 7. Deployment modes

### MVP: host-local / same-LAN

The host desktop starts the room endpoint only when the owner creates a room. Loopback is the default. Same-LAN mode requires the owner to enable network binding and accept the exposure warning. This proves room lifecycle, event sync, roles and revocation without a hosted dependency.

### Later: self-hosted remote

Allow an owner to run the same room service on a machine they control, with TLS termination and an authenticated connection back to the desktop runtime. Keep Runner and workspace authority on the trusted host. Provide documented reverse-proxy configuration rather than silently opening router ports.

### Later optional: rendezvous / relay

A relay may exchange connection metadata or forward encrypted traffic for NAT traversal. It must not store workspace content, hold provider keys, execute tools, or become the source of truth. This is explicitly outside MVP and must remain optional.

## 8. Concurrency and mission integration

- The existing mission loop and worker scheduler remain unchanged as execution engines.
- Room messages are journaled as external human events and delivered to the lead at a safe turn boundary.
- If the mission is paused or awaiting approval, accepted instructions remain queued until the host resumes or resolves the gate.
- If two collaborators submit instructions, preserve server sequence order; the owner can combine or discard them. Do not attempt automatic merging of conflicting instructions.
- Existing workspace mutation serialization and Runner approval gates remain authoritative.
- No collaborative file editing in MVP. Guests review diffs/previews and comment; only the host/agent modifies workspace files.
- A room may observe all delegated worker lifecycle events only through the safe event projector; worker prompts and private context remain hidden.

## 9. MVP scope and non-goals

### Include

1. Host creates a room for one running mission.
2. Host creates a time-limited invite link for collaborator or observer.
3. One guest joins from another browser/device without a Breezy account.
4. Guest receives a real-time, redacted mission status/activity stream.
5. Guest can comment; collaborator can submit an instruction if host enabled it.
6. Host can accept/reject instructions and remains the only approver for Runner actions.
7. Host can revoke a participant/invite and close the room.
8. Reconnect replays events or obtains a fresh snapshot with a visible gap indicator.
9. Room can be disabled entirely; normal single-user missions work exactly as before.

### Explicitly out of scope

- Shared filesystem mounts or simultaneous file editing.
- Guest terminal or arbitrary tool access.
- Guests approving writes/commands.
- Shared provider/model credentials.
- Multi-host distributed missions or worker agents running on guest devices.
- Public room directory, mandatory cloud accounts, paid relay, or hosted database.
- CRDT/OT collaboration. There is no shared editable document in this MVP.

## 10. Failure handling

- Host process stops: room is unavailable; guests see disconnected/host-offline, not stale "live" status.
- Guest disconnects: mission continues; replay on reconnect.
- Event cursor expired: send snapshot and a visible activity-gap notice.
- Host restarts: rooms default closed unless a future explicit resume design is added. Do not silently resurrect old bearer links.
- Invalid/revoked/expired token: deny without revealing whether a room exists.
- Event projection fails: fail closed for that event, record a safe diagnostic, and do not broadcast raw internal data.
- Command validation or authorization fails: reject and audit; never fall through to Runner.
- Room store unavailable: room creation/invitation fails; mission execution remains available.

## 11. Threat model

| Threat | Mitigation |
|---|---|
| Invite link leaked or forwarded | High entropy, short expiry, one-time exchange, revocation, role scope, clear warning |
| Guest attempts path traversal or tool invocation | No file/tool RPC exposed; strict typed command allowlist |
| Guest forges owner identity | Server-side session role binding; owner identity never supplied by client |
| XSS steals room credential | Strict CSP, no unsafe HTML, secure cookie/session handling, origin checks |
| WebSocket CSWSH / cross-origin join | Exact origin allowlist, token exchange, reject unexpected origins |
| Secret leaks through events | Allowlisted event projection, redaction tests, no raw tool args/output by default |
| Replay / duplicate commands | Sequence numbers, command IDs, idempotency keys, role revalidation |
| Denial of service | Connection, message-size, rate, queue and replay-retention limits |
| Concurrent conflicting instructions | Ordered queue; owner-mediated acceptance |
| Host network exposure | Loopback default, explicit network opt-in, TLS for remote use, visible status |

## 12. Validation plan

Automated tests must cover:

- Invite token entropy/hash-at-rest, expiry, single-use (if enabled), revocation, and cross-room isolation.
- Observer/collaborator/owner permission matrix, including attempts to invoke hidden or forged commands.
- Guest cannot access Runner, files, terminal, environment, provider credentials, or raw journal.
- Event projection redacts absolute paths, tokens, secrets, raw tool arguments and unapproved output.
- Ordered event delivery, duplicate suppression, bounded replay, snapshot fallback and visible gap.
- Reconnect after transient network loss; host shutdown produces an offline state.
- Concurrent comments/instructions preserve sequence; instructions wait for owner acceptance.
- Room close revokes all credentials.
- Mission execution still works with collaboration disabled and when room service fails.
- Linux and Windows packaging/launch tests; desktop manual smoke test before declaring release-ready.

## 13. Implementation sequence

1. **Protocol and security primitives:** typed event/command schemas, token store, roles, redaction projector, unit tests. No network listener yet.
2. **Local room manager:** attach/detach a room to an existing mission; persist room metadata and event cursors.
3. **WebSocket transport:** loopback-only listener, token exchange, snapshots, ordered replay, reconnect.
4. **Guest read-only client:** activity, status, participants and disconnect states.
5. **Comments and owner-mediated instructions:** ordered comments; opt-in collaborator suggestions; host accepts/rejects.
6. **Network sharing hardening:** explicit LAN/remote opt-in, TLS deployment guidance, rate limits and threat-model review.
7. **Release validation:** CI on Linux/Windows, package smoke tests, and manual UI acceptance.

Each phase should be a focused PR. Do not merge the network listener until security primitives and permission tests are in place.

## 14. Decision summary

Adopt a **host-authoritative, event-driven, optional collaboration room**. Reuse the existing mission runtime and journal as the execution/state foundation, but add a separate authenticated room protocol and safe event projection. Start with local/LAN self-hosting; defer relay and shared editing. Keep all file, terminal, model, approval and mission-control authority with the host.

This complements the mission-team scheduler: mission teams coordinate AI workers; mission rooms coordinate humans around a mission and its agents.
