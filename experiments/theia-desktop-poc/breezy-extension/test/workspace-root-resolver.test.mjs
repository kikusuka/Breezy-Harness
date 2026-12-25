import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { resolveConfiguredWorkspaceRoot } from "../src/node/workspace-root-resolver.mjs";

test("resolves relative project roots against the workspace file", () => {
    const workspaceFile = path.resolve("/work/demo/demo.code-workspace");
    assert.equal(
        resolveConfiguredWorkspaceRoot(workspaceFile, "/work/api", [{ path: "../api" }]),
        path.resolve("/work/api")
    );
});

test("accepts an explicitly configured file URI root", () => {
    const workspaceFile = path.resolve("/work/demo/demo.code-workspace");
    const root = path.resolve("/work/web");
    const uri = pathToFileURL(root).href;
    assert.equal(resolveConfiguredWorkspaceRoot(workspaceFile, root, [{ path: uri }]), root);
});

test("rejects paths that are not declared by the active workspace", () => {
    assert.throws(
        () => resolveConfiguredWorkspaceRoot("/work/demo.code-workspace", "/private/other", [{ path: "../api" }]),
        /not part of the active multi-root workspace/
    );
});

test("rejects malformed workspace metadata", () => {
    assert.throws(
        () => resolveConfiguredWorkspaceRoot("/work/demo.code-workspace", "/work/api", undefined),
        /valid workspace file/
    );
});
