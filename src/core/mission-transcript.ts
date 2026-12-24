export interface MissionTranscriptMessage {
  readonly role: "user" | "assistant" | "tool";
  readonly content: string;
  readonly toolCallId?: string;
}

export interface MissionTranscriptRecord {
  readonly sequence: number;
  readonly type: string;
  readonly payload: unknown;
}

/** Reconstructs a mission's durable conversation without replaying tools. */
export function readMissionTranscript(
  records: readonly MissionTranscriptRecord[],
  runId: string,
): readonly MissionTranscriptMessage[] {
  if (typeof runId !== "string" || !runId.trim()) throw new Error("A mission run ID is required.");
  const messages: MissionTranscriptMessage[] = [];
  const seenToolCalls = new Set<string>();
  for (const record of records) {
    if (record.type === "mission.tool-result" && record.payload && typeof record.payload === "object") {
      const payload = record.payload as { runId?: unknown; callId?: unknown; output?: unknown; error?: unknown };
      if (payload.runId !== runId || typeof payload.callId !== "string" || !payload.callId.trim()) continue;
      if (seenToolCalls.has(payload.callId)) continue;
      if (typeof payload.output === "string") {
        messages.push(Object.freeze({ role: "tool", toolCallId: payload.callId, content: payload.output }));
        seenToolCalls.add(payload.callId);
      } else if (typeof payload.error === "string") {
        messages.push(Object.freeze({ role: "tool", toolCallId: payload.callId, content: "Tool failed: " + payload.error }));
        seenToolCalls.add(payload.callId);
      }
      continue;
    }
    if (record.type !== "mission.message" || !record.payload || typeof record.payload !== "object") continue;
    const payload = record.payload as { runId?: unknown; message?: unknown };
    if (payload.runId !== runId || !payload.message || typeof payload.message !== "object") continue;
    const message = payload.message as Record<string, unknown>;
    if (!["user", "assistant", "tool"].includes(String(message.role)) || typeof message.content !== "string") {
      throw new Error(`Invalid mission transcript message at journal sequence ${record.sequence}.`);
    }
    if (message.role === "tool" && (typeof message.toolCallId !== "string" || !message.toolCallId.trim())) {
      throw new Error(`Tool transcript message is missing its call ID at journal sequence ${record.sequence}.`);
    }
    if (message.role === "tool" && seenToolCalls.has(message.toolCallId as string)) continue;
    if (message.role === "tool") seenToolCalls.add(message.toolCallId as string);
    messages.push(Object.freeze({
      role: message.role as MissionTranscriptMessage["role"],
      content: message.content,
      ...(typeof message.toolCallId === "string" ? { toolCallId: message.toolCallId } : {}),
    }));
  }
  return Object.freeze(messages);
}
