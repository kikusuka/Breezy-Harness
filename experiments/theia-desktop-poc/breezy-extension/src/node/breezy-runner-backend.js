import { injectable, inject } from '@theia/core/shared/inversify';
import { WorkspaceServer } from '@theia/workspace/lib/common/workspace-protocol';
import { RunnerProcessHost } from './runner-process-host.js';
import { fileURLToPath } from 'node:url';

export class BreezyRunnerBackend {
    constructor(workspaceServer) {
        this.workspaceServer = workspaceServer;
        this.host = undefined;
        this.workspaceRoot = undefined;
        this.nextId = 0;
        this.closed = false;
    }

    async request(request) {
        if (this.closed) throw new Error('Breezy Runner backend is stopping.');
        if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error('Invalid Runner request.');
        const method = request.method;
        if (!['status', 'list', 'read'].includes(method)) {
            return { id: String(request.id ?? ''), ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Desktop Runner currently allows status, list, and read only.' } };
        }
        const roots = await this.workspaceServer.getWorkspaceRoots();
        if (!roots || roots.length !== 1) {
            return { id: String(request.id ?? ''), ok: false, error: { code: 'WORKSPACE_REQUIRED', message: 'Open exactly one project folder before using Runner.' } };
        }
        const root = roots[0].fsPath();
        if (!this.host || this.workspaceRoot !== root) {
            await this.host?.stop();
            this.workspaceRoot = root;
            const runnerEntry = fileURLToPath(new URL('../../src/node/breezy-runner-process.mjs', import.meta.url));
            this.host = new RunnerProcessHost({ workspaceRoot: root, runnerEntry });
        }
        const id = String(++this.nextId);
        return this.host.request({ ...request, id, method });
    }

    async onStop() {
        this.closed = true;
        await this.host?.stop();
        this.host = undefined;
    }
}

inject(WorkspaceServer)(BreezyRunnerBackend, undefined, 0);
injectable()(BreezyRunnerBackend);
