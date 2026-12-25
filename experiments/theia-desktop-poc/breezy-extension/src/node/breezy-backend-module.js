import { ConnectionHandler, RpcConnectionHandler } from "@theia/core/lib/common/messaging";
import { inject, injectable } from "@theia/core/shared/inversify";
import { ConnectionContainerModule } from "@theia/core/lib/node/messaging/connection-container-module";
import URI from "@theia/core/lib/common/uri";
import { WorkspaceServer } from "@theia/workspace/lib/common";
import { LanguageModelRegistry } from "@theia/ai-core/lib/common";
import { CancellationTokenSource } from "@theia/core";
import { BreezyRunnerService, breezyRunnerPath } from "../common/breezy-runner-protocol.js";
import { createBreezyDesktopRuntime } from "./breezy-desktop-runtime.js";
import { createRequire } from "node:module";
import { resolveRunnerEntryPath } from "./runner-entry-path.mjs";
import path from "node:path";
import { lstat, readFile } from "node:fs/promises";
import * as jsoncparser from "jsonc-parser";
import { resolveConfiguredWorkspaceRoot } from "./workspace-root-resolver.mjs";

class BreezyRunnerServiceImpl {
    constructor(workspaceServer, languageModelRegistry) {
        this.workspaceServer = workspaceServer;
        this.languageModelRegistry = languageModelRegistry;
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
        if (!activeUri) throw new Error("No active Theia workspace is available for this Breezy operation.");
        if (requestedUri.scheme !== "file") throw new Error("Remote project folders are not enabled for Breezy Runner yet.");
        const root = requestedUri.path.fsPath();
        const isActiveWorkspace = activeUri.scheme === "file" && path.resolve(activeUri.path.fsPath()) === path.resolve(root);
        if (!isActiveWorkspace && !(allowInactive && this.trustedWorkspaceUris.has(requestedUri.toString()))) {
            if (activeUri.scheme !== "file") {
                throw new Error("The active workspace is not a local workspace. Breezy Runner requires a local project folder.");
            }
            const activePath = activeUri.path.fsPath();
            const activeStat = await lstat(activePath);
            if (!activeStat.isFile()) {
                throw new Error("The requested project is not the active workspace folder.");
            }
            const source = await readFile(activePath, "utf8");
            const parseErrors = [];
            const workspaceData = jsoncparser.parse(jsoncparser.stripComments(source), parseErrors, { allowTrailingComma: true });
            if (parseErrors.length || !workspaceData || !Array.isArray(workspaceData.folders)) {
                throw new Error("The active multi-root workspace file is invalid; no project root was trusted.");
            }
            resolveConfiguredWorkspaceRoot(activePath, root, workspaceData.folders);
            this.trustedWorkspaceUris.add(requestedUri.toString());
        } else {
            this.trustedWorkspaceUris.add(requestedUri.toString());
        }
        if (!(await lstat(root)).isDirectory()) {
            throw new Error("The selected Breezy project folder is no longer available.");
        }
        return root;
    }
    async execute(request, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        return runtime.execute(request);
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
    async listPendingApprovals(expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri, true);
        const runtime = await this.getRuntime(root);
        return runtime.listPendingApprovals();
    }
    async resolveApproval(id, approved, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri, true);
        const runtime = await this.getRuntime(root);
        return runtime.resolveApproval(id, approved === true);
    }
    async startMission(input, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        const model = await this.languageModelRegistry.getLanguageModel(input?.modelId);
        if (!model || model.status?.status !== "ready") {
            throw new Error("The exact selected model is unavailable. Choose a ready model; Breezy will not silently substitute another.");
        }
        return runtime.startMission(input, model, () => new CancellationTokenSource());
    }
    async resumeMissionAfterRestart(input, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        const model = await this.languageModelRegistry.getLanguageModel(input?.modelId);
        if (!model || model.id !== input?.modelId || model.status?.status !== "ready") {
            throw new Error("The exact original model is unavailable or not ready. No fallback was used.");
        }
        if (typeof input?.sessionId !== "string" || !input.sessionId.trim()) {
            throw new Error("The original chat session is required to recover this mission.");
        }
        return runtime.startMission({ ...input, resumeExisting: true }, model, () => new CancellationTokenSource());
    }
    async getMissionDetails(runId, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri, true);
        const runtime = await this.getRuntime(root);
        return runtime.getMissionDetails(runId);
    }
    async listUnresolvedToolDispatches(expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        return runtime.listUnresolvedToolDispatches();
    }
    async reconcileToolDispatch(runId, callId, outcome, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri, true);
        const runtime = await this.getRuntime(root);
        if (outcome !== "applied" && outcome !== "not_applied") throw new Error("A valid reconciliation outcome is required.");
        return runtime.reconcileToolDispatch(runId, callId, outcome);
    }
    async reviewMission(runId, summary, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        return runtime.reviewMission(runId, summary);
    }
    async pauseMission(runId, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri, true);
        const runtime = await this.getRuntime(root);
        return runtime.pauseMission(runId);
    }
    async resumeMission(runId, input, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        return runtime.resumeMission(runId, input);
    }
    async cancelMission(runId, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri, true);
        const runtime = await this.getRuntime(root);
        return runtime.cancelMission(runId);
    }
    async transitionMission(id, nextStatus, options, expectedWorkspaceUri) {
        const allowInactive = nextStatus === "paused" || nextStatus === "cancelled";
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri, allowInactive);
        const runtime = await this.getRuntime(root);
        return runtime.transitionMission(id, nextStatus, options);
    }
    async listMissions(expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri);
        const runtime = await this.getRuntime(root);
        return runtime.listMissions();
    }
    async listMissionTranscript(runId, expectedWorkspaceUri) {
        const root = await this.getWorkspaceRoot(expectedWorkspaceUri, true);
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
inject(LanguageModelRegistry)(BreezyRunnerServiceImpl, undefined, 1);
injectable()(BreezyRunnerServiceImpl);

export default ConnectionContainerModule.create(({ bind }) => {
    bind(BreezyRunnerService).to(BreezyRunnerServiceImpl).inSingletonScope();
    bind(ConnectionHandler)
        .toDynamicValue(ctx => new RpcConnectionHandler(breezyRunnerPath, () => ctx.container.get(BreezyRunnerService)))
        .inSingletonScope();
});
