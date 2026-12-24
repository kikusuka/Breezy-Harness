import { ConnectionHandler, RpcConnectionHandler } from "@theia/core/lib/common/messaging";
import { ContainerModule, inject, injectable } from "@theia/core/shared/inversify";
import URI from "@theia/core/lib/common/uri";
import { WorkspaceServer } from "@theia/workspace/lib/common";
import { BreezyRunnerService, breezyRunnerPath } from "../common/breezy-runner-protocol.js";
import { createBreezyDesktopRuntime } from "./breezy-desktop-runtime.js";
import { createRequire } from "node:module";
import path from "node:path";
import { lstat } from "node:fs/promises";

class BreezyRunnerServiceImpl {
    constructor(workspaceServer) {
        this.workspaceServer = workspaceServer;
        this.runtimes = new Map();
    }
    async getWorkspaceRoot() {
        const uriString = await this.workspaceServer.getMostRecentlyUsedWorkspace();
        if (!uriString) throw new Error("Open a local project folder before using Breezy workspace tools.");
        const uri = new URI(uriString);
        if (uri.scheme !== "file") throw new Error("Remote workspaces are not enabled for Breezy Runner yet.");
        const root = uri.path.fsPath();
        if (!(await lstat(root)).isDirectory()) {
            throw new Error("Breezy Runner currently requires one local folder, not a multi-root workspace file.");
        }
        return root;
    }
    async execute(request, approved) {
        const root = await this.getWorkspaceRoot();
        const runtime = await this.getRuntime(root);
        return runtime.execute({ ...request, approved: approved === true });
    }
    async getModelAdaptation(input) {
        const root = await this.getWorkspaceRoot();
        const runtime = await this.getRuntime(root);
        return runtime.getModelAdaptation(input);
    }
    async createMission(id, options) {
        const root = await this.getWorkspaceRoot();
        const runtime = await this.getRuntime(root);
        return runtime.createMission(id, options);
    }
    async transitionMission(id, nextStatus, options) {
        const root = await this.getWorkspaceRoot();
        const runtime = await this.getRuntime(root);
        return runtime.transitionMission(id, nextStatus, options);
    }
    async listMissions() {
        const root = await this.getWorkspaceRoot();
        const runtime = await this.getRuntime(root);
        return runtime.listMissions();
    }
    async listActivityEvents(limit) {
        const root = await this.getWorkspaceRoot();
        const runtime = await this.getRuntime(root);
        return runtime.listActivityEvents(limit);
    }
    async recordMissionReviewOutcome(runId, outcome) {
        const root = await this.getWorkspaceRoot();
        const runtime = await this.getRuntime(root);
        return runtime.recordMissionReviewOutcome(runId, outcome);
    }
    async getRuntime(root) {
        const key = path.resolve(root);
        if (!this.runtimes.has(key)) {
            const require = createRequire(import.meta.url);
            const packageJsonPath = require.resolve("@breezy-harness/theia-extension/package.json");
            // Runner is explicitly unpacked from app.asar so the child Node process can read it.
            const asarSegment = `${path.sep}app.asar${path.sep}`;
            const unpackedPackageJsonPath = packageJsonPath.includes(asarSegment)
                ? packageJsonPath.replace(asarSegment, `${path.sep}app.asar.unpacked${path.sep}`)
                : packageJsonPath;
            const extensionRoot = path.dirname(unpackedPackageJsonPath);
            const entry = path.join(extensionRoot, "src", "node", "runner.mjs");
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
