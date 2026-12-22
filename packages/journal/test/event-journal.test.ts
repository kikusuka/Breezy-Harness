import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createEventJournal } from "../src/event-journal.js";

describe("durable event journal", () => {
  let root: string | undefined;
  const createRoot = async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "breezy-journal-"));
    return root;
  };

  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
    root = undefined;
  });

  it("persists ordered events and reopens with the verified chain head", async () => {
    const journal = await createEventJournal(await createRoot());
    const first = await journal.append("run.created", { runId: "r1" }, "2026-12-23T00:00:00.000Z");
    const second = await journal.append("run.started", { runId: "r1" }, "2026-12-23T00:00:01.000Z");
    expect(second.sequence).toBe(2);
    expect(second.previousHash).toBe(first.hash);
    await journal.close();

    const reopened = await createEventJournal(root!);
    expect(reopened.snapshot().map((event) => event.type)).toEqual(["run.created", "run.started"]);
    expect(reopened.headHash).toBe(second.hash);
    await reopened.close();
  });

  it("serializes concurrent appends without losing sequence numbers", async () => {
    const journal = await createEventJournal(await createRoot());
    await Promise.all(Array.from({ length: 40 }, (_, index) => journal.append("test.event", { index })));
    expect(journal.sequence).toBe(40);
    expect(journal.snapshot().map((event) => event.sequence)).toEqual(
      Array.from({ length: 40 }, (_, index) => index + 1),
    );
    await journal.close();
  });

  it("discards only an incomplete final write on recovery", async () => {
    const journal = await createEventJournal(await createRoot());
    await journal.append("run.created", { runId: "r1" });
    const filePath = journal.filePath;
    await journal.close();
    await writeFile(filePath, (await readFile(filePath, "utf8")) + '{"sequence":2');
    const recovered = await createEventJournal(root!);
    expect(recovered.sequence).toBe(1);
    expect((await readFile(filePath, "utf8")).endsWith("\n")).toBe(true);
    await recovered.close();
  });

  it("fails closed when a complete record has been modified", async () => {
    const journal = await createEventJournal(await createRoot());
    await journal.append("run.created", { runId: "r1" });
    const filePath = journal.filePath;
    await journal.close();
    const contents = await readFile(filePath, "utf8");
    await writeFile(filePath, contents.replace('"runId":"r1"', '"runId":"r2"'));
    await expect(createEventJournal(root!)).rejects.toThrow(/checksum mismatch/);
  });

  it("rejects invalid event types, invalid timestamps and oversized payloads", async () => {
    const journal = await createEventJournal(await createRoot());
    await expect(journal.append("Invalid Type", {})).rejects.toThrow(/Event type/);
    await expect(journal.append("test.event", {}, "not-a-date")).rejects.toThrow(/timestamp/);
    await expect(journal.append("test.event", { data: "x".repeat(1024 * 1024) })).rejects.toThrow(/1 MiB/);
    await journal.close();
  });

  it("rejects writes after close", async () => {
    const journal = await createEventJournal(await createRoot());
    await journal.close();
    await expect(journal.append("run.created", {})).rejects.toThrow(/closed/);
  });
});
