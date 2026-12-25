import { describe, expect, it, vi } from "vitest";
import type { RunEventJournal } from "./durable-run-coordinator";
import { denyUnresolvedApprovalsOnStartup } from "./approval-recovery";

function journalWith(events: Array<{ sequence: number; type: string; payload: unknown }>) {
  const records = [...events];
  const journal: RunEventJournal = {
    async append(type, payload, at) {
      const record = { sequence: records.length + 1, type, payload, ...(at ? { at } : {}) };
      records.push(record);
      return record;
    },
    snapshot: () => [...records],
    async close() {},
  };
  return { journal, records };
}

describe("denyUnresolvedApprovalsOnStartup", () => {
  it("durably denies approvals left pending by a process restart using gateway events", async () => {
    const requestA = { id: "a", capability: "workspace.write", resource: "a.txt" };
    const requestB = { id: "b", capability: "process.execute", resource: "node --version" };
    const { journal, records } = journalWith([
      { sequence: 1, type: "permission.approval-requested", payload: { request: requestA } },
      { sequence: 2, type: "permission.approval-requested", payload: { request: requestB } },
      { sequence: 3, type: "permission.decided", payload: { request: requestA, status: "allowed" } },
    ]);
    const result = await denyUnresolvedApprovalsOnStartup(journal, () => "2026-12-24T00:00:00.000Z");
    expect(result).toEqual(["b"]);
    expect(records[records.length - 1]).toMatchObject({
      type: "permission.decided",
      payload: {
        request: requestB,
        status: "denied",
        reason: "Runtime restarted while approval was pending; denied by default.",
      },
    });
  });

  it("does not append events when every approval already has a decision", async () => {
    const request = { id: "a", capability: "workspace.write", resource: "a.txt" };
    const { journal, records } = journalWith([
      { sequence: 1, type: "permission.approval-requested", payload: { request } },
      { sequence: 2, type: "permission.decided", payload: { request, status: "denied" } },
    ]);
    const append = vi.spyOn(journal, "append");
    expect(await denyUnresolvedApprovalsOnStartup(journal)).toEqual([]);
    expect(append).not.toHaveBeenCalled();
    expect(records).toHaveLength(2);
  });

  it("fails startup if a denial cannot be durably appended", async () => {
    const request = { id: "a", capability: "workspace.write", resource: "a.txt" };
    const { journal } = journalWith([
      { sequence: 1, type: "permission.approval-requested", payload: { request } },
    ]);
    vi.spyOn(journal, "append").mockRejectedValue(new Error("disk failure"));
    await expect(denyUnresolvedApprovalsOnStartup(journal)).rejects.toThrow("disk failure");
  });

  it("ignores malformed approval events", async () => {
    const { journal, records } = journalWith([
      { sequence: 1, type: "permission.approval-requested", payload: { request: { id: "" } } },
      { sequence: 2, type: "permission.approval-requested", payload: null },
    ]);
    expect(await denyUnresolvedApprovalsOnStartup(journal)).toEqual([]);
    expect(records).toHaveLength(2);
  });
});
