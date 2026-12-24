import test from "node:test";
import assert from "node:assert/strict";
import { BreezyWorkspaceBindings } from "../src/browser/breezy-workspace-binding.js";

test("binds a chat session to its originating workspace", () => {
  const sessionId = "workspace-binding-test";
  BreezyWorkspaceBindings.bind(sessionId, "file:///project-a");
  assert.equal(BreezyWorkspaceBindings.get(sessionId), "file:///project-a");
  assert.doesNotThrow(() => BreezyWorkspaceBindings.bind(sessionId, "file:///project-a"));
  assert.throws(() => BreezyWorkspaceBindings.bind(sessionId, "file:///project-b"), /different project/);
  BreezyWorkspaceBindings.clear(sessionId);
  assert.equal(BreezyWorkspaceBindings.get(sessionId), undefined);
});

test("rejects empty session and workspace identifiers", () => {
  assert.throws(() => BreezyWorkspaceBindings.bind("", "file:///project-a"), /required/);
  assert.throws(() => BreezyWorkspaceBindings.bind("session", ""), /required/);
});
