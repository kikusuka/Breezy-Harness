import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { resolveRunnerEntryPath } from "../src/node/runner-entry-path.mjs";

test("resolves Runner from Electron's unpacked ASAR tree", () => {
  const packageJson = path.join(path.sep, "opt", "breezy", "resources", "app.asar", "node_modules", "@breezy-harness", "theia-extension", "package.json");
  const expected = path.join(path.sep, "opt", "breezy", "resources", "app.asar.unpacked", "node_modules", "@breezy-harness", "theia-extension", "src", "node", "runner.mjs");
  assert.equal(resolveRunnerEntryPath(packageJson), expected);
});

test("keeps the normal development package path unchanged", () => {
  const packageJson = path.resolve("node_modules", "@breezy-harness", "theia-extension", "package.json");
  assert.equal(resolveRunnerEntryPath(packageJson), path.join(path.dirname(packageJson), "src", "node", "runner.mjs"));
});

test("rejects relative package paths", () => {
  assert.throws(() => resolveRunnerEntryPath("node_modules/theia-extension/package.json"), /absolute/);
});
