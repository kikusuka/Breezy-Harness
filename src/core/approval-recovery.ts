import type { RunEventJournal } from "./durable-run-coordinator";

/**
 * A pending approval is a one-shot capability. It must never survive a process
 * restart as an implicit grant; unresolved requests are durably denied before
 * the runtime accepts new work.
 */
export async function denyUnresolvedApprovalsOnStartup(
  journal: Pick<RunEventJournal, "append" | "snapshot">,
  at: () => string = () => new Date().toISOString(),
): Promise<readonly string[]> {
  const pending = new Map<string, { sequence: number }>();

  for (const event of journal.snapshot()) {
    const payload = event.payload && typeof event.payload === "object"
      ? event.payload as Record<string, unknown>
      : {};
    const requestId = payload.requestId;
    if (typeof requestId !== "string" || !requestId.trim()) continue;

    if (event.type === "permission.approval-pending") {
      pending.set(requestId, { sequence: event.sequence });
    } else if (event.type === "permission.approval-resolved") {
      pending.delete(requestId);
    }
  }

  const unresolved = [...pending.entries()]
    .sort((left, right) => left[1].sequence - right[1].sequence)
    .map(([requestId]) => requestId);

  for (const requestId of unresolved) {
    await journal.append("permission.approval-resolved", {
      requestId,
      approved: false,
      reason: "Runtime restarted while approval was pending; denied by default.",
    }, at());
  }

  return Object.freeze(unresolved);
}
