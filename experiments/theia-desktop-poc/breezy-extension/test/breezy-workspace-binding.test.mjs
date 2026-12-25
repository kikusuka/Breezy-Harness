import test from "node:test";
import assert from "node:assert/strict";
import { BreezyWorkspaceBindings, getWorkspaceIdentity } from "../src/browser/breezy-workspace-binding.js";

test("binds a chat session to its originating workspace", () => {
  const sessionId = "workspace-binding-test";
  BreezyWorkspaceBindings.bind(sessionId, "file:///project-a");
  assert.equal(BreezyWorkspaceBindings.get(sessionId), "file:///project-a");
  assert.doesNotThrow(() => BreezyWorkspaceBindings.bind(sessionId, "file:///project-a"));
  assert.throws(() => BreezyWorkspaceBindings.bind(sessionId, "file:///project-b"), /different workspace/);
  BreezyWorkspaceBindings.clear(sessionId);
  assert.equal(BreezyWorkspaceBindings.get(sessionId), undefined);
});

test("rejects empty session and workspace identifiers", () => {
  assert.throws(() => BreezyWorkspaceBindings.bind("", "file:///project-a"), /required/);
  assert.throws(() => BreezyWorkspaceBindings.bind("session", ""), /required/);
});

test("stores a selected project separately from the workspace session binding", () => {
  const sessionId = "project-binding-test";
  BreezyWorkspaceBindings.bind(sessionId, "file:///work/demo.code-workspace");
  BreezyWorkspaceBindings.setProject(sessionId, "file:///work/api");
  assert.equal(BreezyWorkspaceBindings.get(sessionId), "file:///work/demo.code-workspace");
  assert.equal(BreezyWorkspaceBindings.getProject(sessionId), "file:///work/api");
  BreezyWorkspaceBindings.clear(sessionId);
  assert.equal(BreezyWorkspaceBindings.getProject(sessionId), undefined);
});

test("upgrades a folder-bound session to its containing multi-root workspace", () => {
  const sessionId = "workspace-upgrade-test";
  BreezyWorkspaceBindings.bind(sessionId, "file:///work/api");
  BreezyWorkspaceBindings.rebindWorkspace(sessionId, "file:///work/api", "file:///work/demo.code-workspace");
  assert.equal(BreezyWorkspaceBindings.get(sessionId), "file:///work/demo.code-workspace");
});

test("uses the workspace file identity for multi-root sessions", () => {
  const workspaceService = {
    workspace: { resource: { toString: () => "file:///work/demo.code-workspace" } },
    tryGetRoots: () => [
      { resource: { toString: () => "file:///work/api" } },
      { resource: { toString: () => "file:///work/web" } },
    ],
  };
  assert.equal(getWorkspaceIdentity(workspaceService), "file:///work/demo.code-workspace");
});

test("falls back to a stable sorted root identity when no workspace file exists", () => {
  const workspaceService = {
    tryGetRoots: () => [
      { resource: { toString: () => "file:///work/web" } },
      { resource: { toString: () => "file:///work/api" } },
    ],
  };
  assert.equal(getWorkspaceIdentity(workspaceService), "file:///work/api|file:///work/web");
});
