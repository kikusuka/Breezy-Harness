import type { RunEventJournal } from "./durable-run-coordinator";

/**
 * Approval requests are one-shot capabilities. A request left unanswered when
 * the process exits must be recorded as denied before the runtime accepts work.
 * This consumes the actual permission.approval-requested / permission.decided
 * event schema emitted by runner-gateway.
 */
export async function denyUnresolvedApprovalsOnStartup(
  journal: Pick<RunEventJournal, "append" | "snapshot">,
  at: () => string = () => new Date().toISOString(),
): Promise<readonly string[]> {
  const pending = new Map<string, { sequence: number; request: Record<string, unknown> }>();

  for (const event of journal.snapshot()) {
    const payload = event.payload && typeof event.payload === "object"
      ? event.payload as Record<string, unknown>
      : {};
    const request = payload.request && typeof payload.request === "object"
      ? payload.request as Record<string, unknown>
      : {};
    const requestId = request.id;
    if (typeof requestId !== "string" || !requestId.trim()) continue;

    if (event.type === "permission.approval-requested") {
      pending.set(requestId, { sequence: event.sequence, request });
    } else if (event.type === "permission.decided") {
      pending.delete(requestId);
    }
  }

  const unresolved = [...pending.entries()]
    .sort((left, right) => left[1].sequence - right[1].sequence)
    .map(([requestId, item]) => ({ requestId, request: item.request }));

  for (const item of unresolved) {
    await journal.append("permission.decided", {
      request: item.request,
      status: "denied",
      reason: "Runtime restarted while approval was pending; denied by default.",
      matchedPolicyIds: [],
    }, at());
  }

  return Object.freeze(unresolved.map(item => item.requestId));
}
