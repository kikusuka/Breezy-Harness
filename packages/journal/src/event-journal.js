import { createHash } from "node:crypto";
import { mkdir, open } from "node:fs/promises";
import path from "node:path";

const GENESIS_HASH = "0".repeat(64);
const MAX_EVENT_BYTES = 1024 * 1024;

function digest(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function validateEventType(type) {
  if (typeof type !== "string" || !/^[a-z][a-z0-9._-]{0,95}$/.test(type)) {
    throw new Error("Event type must be a lowercase identifier (maximum 96 characters).");
  }
}

function validatePayload(payload) {
  let serialized;
  try {
    serialized = JSON.stringify(payload);
  } catch {
    throw new Error("Event payload must be JSON-serializable.");
  }
  if (serialized === undefined) throw new Error("Event payload must be a JSON value.");
  if (Buffer.byteLength(serialized, "utf8") > MAX_EVENT_BYTES) {
    throw new Error("Event payload exceeds the 1 MiB limit.");
  }
  return JSON.parse(serialized);
}

function decodeLines(contents) {
  if (contents.length === 0) return { lines: [], validBytes: 0, truncatedTail: false };
  const lastNewline = contents.lastIndexOf("\n");
  const validText = lastNewline < 0 ? "" : contents.slice(0, lastNewline);
  const lines = validText ? validText.split("\n") : [];
  return {
    lines,
    validBytes: Buffer.byteLength(contents.slice(0, lastNewline + 1), "utf8"),
    truncatedTail: lastNewline !== contents.length - 1,
  };
}

function verifyRecord(record, expectedSequence, previousHash) {
  if (!record || typeof record !== "object"
    || record.sequence !== expectedSequence
    || typeof record.at !== "string" || Number.isNaN(Date.parse(record.at))
    || typeof record.type !== "string"
    || record.previousHash !== previousHash
    || typeof record.hash !== "string") {
    throw new Error(`Event journal integrity failure at sequence ${expectedSequence}.`);
  }
  validateEventType(record.type);
  const unsigned = {
    sequence: record.sequence,
    at: record.at,
    type: record.type,
    payload: record.payload,
    previousHash: record.previousHash,
  };
  if (digest(unsigned) !== record.hash) {
    throw new Error(`Event journal checksum mismatch at sequence ${expectedSequence}.`);
  }
  return record.hash;
}

/**
 * Opens an append-only, hash-chained local event journal.
 * A torn final write is discarded on open; corruption in a complete record
 * fails closed and is never silently rewritten.
 */
export async function createEventJournal(workspaceRoot, options = {}) {
  if (typeof workspaceRoot !== "string" || !workspaceRoot.trim()) {
    throw new Error("A workspace root is required.");
  }
  const directory = path.join(path.resolve(workspaceRoot), ".breezy", "runtime");
  await mkdir(directory, { recursive: true });
  const filePath = path.join(directory, "events.jsonl");
  let handle = await open(filePath, "a+");

  let closed = false;
  let closePromise;
  let queue = Promise.resolve();
  let sequence = 0;
  let previousHash = GENESIS_HASH;
  const records = [];

  try {
    const contents = await handle.readFile({ encoding: "utf8" });
    const decoded = decodeLines(contents);
    if (decoded.truncatedTail) {
      // Windows does not permit ftruncate on a handle opened with append mode.
      // Reopen without O_APPEND for the recovery-only truncation, then restore
      // the append handle used for normal journal writes.
      await handle.close();
      const recoveryHandle = await open(filePath, "r+");
      try {
        await recoveryHandle.truncate(decoded.validBytes);
        await recoveryHandle.sync();
      } finally {
        await recoveryHandle.close();
      }
      handle = await open(filePath, "a+");
    }
    for (const [index, line] of decoded.lines.entries()) {
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        throw new Error(`Event journal contains invalid JSON at sequence ${index + 1}.`);
      }
      previousHash = verifyRecord(record, index + 1, previousHash);
      records.push(Object.freeze(record));
    }
    sequence = records.length;
  } catch (error) {
    await handle.close();
    throw error;
  }

  async function append(type, payload, at = new Date().toISOString()) {
    validateEventType(type);
    if (typeof at !== "string" || Number.isNaN(Date.parse(at))) {
      throw new Error("Event timestamp must be a valid date string.");
    }
    const safePayload = validatePayload(payload);
    const operation = queue.then(async () => {
      if (closed || closePromise) throw new Error("Event journal is closed.");
      const unsigned = {
        sequence: sequence + 1,
        at,
        type,
        payload: safePayload,
        previousHash,
      };
      const record = { ...unsigned, hash: digest(unsigned) };
      const line = JSON.stringify(record) + "\n";
      if (Buffer.byteLength(line, "utf8") > MAX_EVENT_BYTES + 4096) {
        throw new Error("Serialized event exceeds the journal record limit.");
      }
      await handle.write(line, null, "utf8");
      await handle.sync();
      sequence = record.sequence;
      previousHash = record.hash;
      records.push(Object.freeze(record));
      return Object.freeze(record);
    });
    queue = operation.catch(() => undefined);
    return operation;
  }

  function close() {
    if (closePromise) return closePromise;
    closePromise = (async () => {
      await queue;
      closed = true;
      await handle.sync();
      await handle.close();
    })();
    return closePromise;
  }

  return Object.freeze({
    filePath,
    append,
    close,
    snapshot: () => Object.freeze([...records]),
    get sequence() { return sequence; },
    get headHash() { return previousHash; },
  });
}
