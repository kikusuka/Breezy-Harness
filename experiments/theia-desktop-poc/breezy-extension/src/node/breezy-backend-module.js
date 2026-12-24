import { ConnectionHandler, RpcConnectionHandler } from "@theia/core/lib/common/messaging";
import { ContainerModule, inject, injectable } from "@theia/core/shared/inversify";
import URI from "@theia/core/lib/common/uri";
import { WorkspaceServer } from "@theia/workspace/lib/common";
import { BreezyRunnerService, breezyRunnerPath } from "../common/breezy-runner-protocol.js";
import { createBreezyDesktopRuntime } from "./breezy-desktop-runtime.js";
import { createRequire } from "node:module";
import { resolveRunnerEntryPath } from "./runner-entry-path.mjs";
import path from "node:path";
import { lstat } from "node:fs/promises";

class BreezyRunnerServiceImpl {
    constructor(workspaceServer) {
        this.workspaceServer = workspaceServer;
        this.runtimes = new Map();
        this.trustedWorkspaceUris = new Set();
    }
    async getWorkspaceRoot(expectedWorkspaceUri, allowInactive = false) {
        const uriString = await this.workspaceServer.getMostRecentlyUsedWorkspace();
        if (typeof expectedWorkspaceUri !== "string" || !expectedWorkspaceUri.trim()) {
            throw new Error("Breezy requests must be pinned to the workspace that initiated them.");
        }
        const activeUri = uriString ? new URI(uriString) : undefined;
        const requestedUri = new URI(expectedWorkspaceUri);
        if (!activeUri || activeUri.toString() !== requestedUri.toString()) {
            if (!allowInactive || !this.trustedWorkspaceUris.has(requestedUri.toString())) {
                throw new Error("The active workspace changed while this Breezy operation was pending. Retry from the originating project.");
            }
        } else {
            this.trustedWorkspaceUris.add(activeUri.toString());
        }
        if (requestedUri.scheme !== "file") throw new Error("Remote workspaces are not enabled for Breezy Runner yet.");
        const root = requestedUri.path.fsPath();
        if (!(await lstat(root)).isDirectory()) {
            throw new Error("Breezy Runner currently requires one local folder, not a multi-root workspace file.");
        }
        return root;
    }
    async execute(request, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        return runtime.execute(request);
    }
    async listPendingApprovals(expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        return runtime.listPendingApprovals();
    }
    async resolveApproval(id, approved, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        return runtime.resolveApproval(id, approved);
    }
    async getModelAdaptation(input, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        return runtime.getModelAdaptation(input);
    }
    async createMission(id, options, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        return runtime.createMission(id, options);
    }
    async transitionMission(id, nextStatus, options, expectedWorkspaceUri) {
        const allowInactive = nextStatus === "paused" || nextStatus === "cancelled";
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri, allowInactive);
        const runtime = await this.getRuntime(root);
        return runtime.transitionMission(id, nextStatus, options);
    }
    async completeMissionReview(id, review, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        return runtime.completeMissionReview(id, review);
    }
    async listMissions(expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        return runtime.listMissions();
    }
    async listMissionTranscript(runId, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        return runtime.listMissionTranscript(runId);
    }
    async listActivityEvents(limit, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        return runtime.listActivityEvents(limit);
    }
    async recordMissionReviewOutcome(runId, outcome, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        return runtime.recordMissionReviewOutcome(runId, outcome);
    }
    async getRuntime(root) {
        const key = path.resolve(root);
        if (!this.runtimes.has(key)) {
            const require = createRequire(import.meta.url);
            const packageJsonPath = require.resolve("@breezy-harness/theia-extension/package.json");
            const entry = resolveRunnerEntryPath(packageJsonPath);
            this.runtimes.set(key, createBreezyDesktopRuntime(key, entry));
        }
        return this.runtimes.get(key);
    }
    async dispose() {
        const all = await Promise.all(this.runtimes.values());
        await Promise.all(all.map(runtime => runtime.dispose()));
        this.runtimes.clear();
    }
}
inject(WorkspaceServer)(BreezyRunnerServiceImpl, undefined, 0);
injectable()(BreezyRunnerServiceImpl);

export default new ContainerModule(bind => {
    bind(BreezyRunnerService).to(BreezyRunnerServiceImpl).inSingletonScope();
    bind(ConnectionHandler)
        .toDynamicValue(ctx => new RpcConnectionHandler(breezyRunnerPath, () => ctx.container.get(BreezyRunnerService)))
        .inSingletonScope();
});
