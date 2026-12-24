import { inject, injectable } from '@theia/core/shared/inversify';
import { Widget } from '@theia/core/lib/browser';
import { FileService } from '@theia/filesystem/lib/browser/file-service';
import { WorkspaceService } from '@theia/workspace/lib/browser/workspace-service';
import { ChatAgentLocation, ChatService } from '@theia/ai-chat/lib/common';
import { LanguageModelRegistry } from '@theia/ai-core/lib/common';
import { BreezyRunnerClient } from '../common/breezy-runner-protocol.js';
import { BreezyWorkspaceBindings } from './breezy-workspace-binding.js';
import { parseMissions, serializeMissions, MAX_MISSIONS } from './mission-store.js';

const STORE_NAME = 'missions.json';
const TERMINAL_STATES = new Set(['completed', 'failed', 'cancelled']);

function classifyMissionTask(text) {
    if (/\b(json|yaml|csv|schema|structured output)\b/i.test(text)) return 'structured';
    if (/\b(research|compare|sources|investigate|survey|latest)\b/i.test(text)) return 'research';
    if (/\b(code|implement|fix|refactor|debug|test|build|typescript|python|function|class)\b/i.test(text)) return 'coding';
    return 'analysis';
}

export class BreezyMissionsWidget extends Widget {
    static ID = 'breezy.missions';

    constructor(workspaceService, fileService, chatService, runnerClient, languageModelRegistry) {
        super();
        this.workspaceService = workspaceService;
        this.fileService = fileService;
        this.chatService = chatService;
        this.runnerClient = runnerClient;
        this.languageModelRegistry = languageModelRegistry;
        this.items = [];
        this.runSnapshots = new Map();
        this.runtimeAvailable = false;
        this.currentWorkspaceUri = undefined;
        this.pausedRunIds = new Set();
        this.cancelledRunIds = new Set();
        this.writeQueue = Promise.resolve();
        this.loadRevision = 0;
        this.busyIds = new Set();
        this.approvals = [];
        this.id = BreezyMissionsWidget.ID;
        this.title.label = 'Missions';
        this.title.caption = 'Durable project missions';
        this.title.closable = true;
        this.node.classList.add('breezy-missions-widget');

        this.content = document.createElement('section');
        this.content.className = 'breezy-missions-content';
        const heading = document.createElement('h2');
        heading.textContent = 'Missions';
        this.content.appendChild(heading);
        const intro = document.createElement('p');
        intro.className = 'breezy-missions-intro';
        intro.textContent = 'Run a task through @Breezy, recover interrupted work, and review the result before marking it complete.';
        this.content.appendChild(intro);

        this.form = document.createElement('form');
        this.form.className = 'breezy-missions-form';
        this.input = document.createElement('input');
        this.input.type = 'text';
        this.input.maxLength = 240;
        this.input.required = true;
        this.input.placeholder = 'What needs to get done?';
        this.input.setAttribute('aria-label', 'Mission title');
        this.submit = document.createElement('button');
        this.submit.type = 'submit';
        this.submit.textContent = 'Add mission';
        this.form.append(this.input, this.submit);
        this.form.addEventListener('submit', event => {
            event.preventDefault();
            void this.addMission();
        });
        this.content.appendChild(this.form);

        this.status = document.createElement('p');
        this.status.className = 'breezy-missions-status';
        this.status.setAttribute('role', 'status');
        this.content.appendChild(this.status);
        this.approvalSection = document.createElement('section');
        this.approvalSection.className = 'breezy-mission-approvals';
        this.content.appendChild(this.approvalSection);
        this.list = document.createElement('div');
        this.list.className = 'breezy-missions-list';
        this.content.appendChild(this.list);
        this.node.appendChild(this.content);

        this.workspaceListener = this.workspaceService.onWorkspaceChanged(() => { void this.handleWorkspaceChange(); });
        this.disposed.connect(() => this.workspaceListener.dispose());
        this.approvalPoll = setInterval(() => { void this.refreshApprovals(); }, 1500);
        this.disposed.connect(() => clearInterval(this.approvalPoll));
        void this.load();
    }

    async handleWorkspaceChange() {
        const previousWorkspaceUri = this.currentWorkspaceUri;
        const nextWorkspaceUri = this.getWorkspaceUri();
        if (previousWorkspaceUri && previousWorkspaceUri !== nextWorkspaceUri) {
            for (const item of this.items) {
                const snapshot = item.runId ? this.runSnapshots.get(item.runId) : undefined;
                if (snapshot?.status === 'running') {
                    await this.pauseMissionForWorkspaceChange(item, previousWorkspaceUri);
                }
            }
        }
        await this.load();
    }

    async pauseMissionForWorkspaceChange(item, workspaceUri) {
        if (!item.runId || this.pausedRunIds.has(item.runId)) return;
        this.pausedRunIds.add(item.runId);
        try {
            await this.runnerClient.transitionMission(item.runId, 'paused', undefined, workspaceUri);
        } catch {
            this.pausedRunIds.delete(item.runId);
            // A process restart also recovers any durable run left in running state.
        }
    }

    getWorkspaceUri() {
        const roots = this.workspaceService.tryGetRoots();
        return roots.length === 1 && roots[0].resource.scheme === 'file'
            ? roots[0].resource.toString() : undefined;
    }

    getStoreUri() {
        const roots = this.workspaceService.tryGetRoots();
        if (roots.length !== 1 || roots[0].resource.scheme !== 'file') return undefined;
        return roots[0].resource.resolve('.breezy').resolve(STORE_NAME);
    }

    async load() {
        const revision = ++this.loadRevision;
        const uri = this.getStoreUri();
        const workspaceUri = this.getWorkspaceUri();
        this.currentWorkspaceUri = workspaceUri;
        if (!uri || !workspaceUri) {
            this.items = [];
            this.runSnapshots.clear();
            this.runtimeAvailable = false;
            this.status.textContent = this.workspaceService.tryGetRoots().length
                ? 'Open one local project folder to use its mission list.'
                : 'Open a local project folder to create project missions.';
            this.render();
            return;
        }
        try {
            let items = [];
            if (await this.fileService.exists(uri)) {
                const raw = await this.fileService.read(uri);
                items = parseMissions(raw.value);
            }
            if (revision !== this.loadRevision || this.getStoreUri()?.toString() !== uri.toString()) return;
            this.items = items;
            try {
                const runs = await this.runnerClient.listMissions(workspaceUri);
                if (revision !== this.loadRevision || this.getStoreUri()?.toString() !== uri.toString()) return;
                this.runSnapshots = new Map(runs.map(run => [run.id, run]));
                this.runtimeAvailable = true;
                this.status.textContent = 'Missions and lifecycle states loaded from this project.';
            } catch {
                this.runSnapshots.clear();
                this.runtimeAvailable = false;
                this.status.textContent = 'Mission records loaded. Durable run service is unavailable; execution controls are disabled.';
            }
        } catch (error) {
            if (revision !== this.loadRevision || this.getStoreUri()?.toString() !== uri.toString()) return;
            this.items = [];
            this.status.textContent = error instanceof Error ? error.message : 'Could not read project missions.';
        }
        this.render();
    }

    async refreshApprovals() {
        const workspaceUri = this.getWorkspaceUri();
        if (!workspaceUri || !this.runtimeAvailable) { this.approvals = []; this.renderApprovals(); return; }
        try { this.approvals = await this.runnerClient.listPendingApprovals(workspaceUri); this.renderApprovals(); }
        catch { /* Core denies unanswered approvals when they expire. */ }
    }

    async resolveApproval(id, approved) {
        const workspaceUri = this.getWorkspaceUri();
        if (!workspaceUri) return;
        try {
            await this.runnerClient.resolveApproval(id, approved, workspaceUri);
            await this.refreshApprovals();
            this.status.textContent = approved ? 'Operation approved once.' : 'Operation denied.';
        } catch (error) { this.status.textContent = error instanceof Error ? error.message : 'Could not resolve approval.'; }
    }

    renderApprovals() {
        this.approvalSection.replaceChildren();
        if (!this.approvals.length) return;
        const heading = document.createElement('h3');
        heading.textContent = 'Approval requests';
        this.approvalSection.appendChild(heading);
        for (const request of this.approvals) {
            const row = document.createElement('article');
            row.className = 'breezy-mission-approval';
            const description = document.createElement('p');
            description.textContent = request.capability + ': ' + request.resource;
            const approve = document.createElement('button');
            approve.type = 'button'; approve.textContent = 'Approve once';
            approve.addEventListener('click', () => { void this.resolveApproval(request.id, true); });
            const deny = document.createElement('button');
            deny.type = 'button'; deny.textContent = 'Deny';
            deny.addEventListener('click', () => { void this.resolveApproval(request.id, false); });
            row.append(description, approve, deny);
            this.approvalSection.appendChild(row);
        }
    }

    async persist(uri, snapshot) {
        if (!uri) throw new Error('Open exactly one local project folder before saving missions.');
        const folder = uri.parent;
        if (!await this.fileService.exists(folder)) await this.fileService.createFolder(folder);
        await this.fileService.write(uri, serializeMissions(snapshot));
    }

    async enqueuePersist(expectedWorkspaceUri) {
        const workspaceUri = expectedWorkspaceUri ?? this.getWorkspaceUri();
        const snapshot = this.items.map(item => ({ ...item }));
        this.writeQueue = this.writeQueue.catch(() => undefined).then(() => {
            if (!workspaceUri || this.getWorkspaceUri() !== workspaceUri) {
                throw new Error('The active workspace changed before the mission record could be saved.');
            }
            return this.persist(this.getStoreUri(), snapshot);
        });
        return this.writeQueue;
    }

    async addMission() {
        const title = this.input.value.trim();
        const workspaceUri = this.getWorkspaceUri();
        if (!title) return;
        if (!workspaceUri) {
            this.status.textContent = 'Open one local project folder before adding a mission.';
            return;
        }
        if (this.items.length >= MAX_MISSIONS) {
            this.status.textContent = 'This project has reached the 500-mission limit.';
            return;
        }
        this.items = [...this.items, {
            id: globalThis.crypto.randomUUID(),
            title,
            status: 'open',
            createdAt: new Date().toISOString()
        }];
        this.input.value = '';
        this.render();
        try {
            await this.enqueuePersist(workspaceUri);
            this.status.textContent = 'Mission saved in this project.';
        } catch (error) {
            this.status.textContent = error instanceof Error ? error.message : 'Could not save mission.';
            await this.load();
        }
    }

    async saveMissionPatch(id, patch, expectedWorkspaceUri) {
        if (!expectedWorkspaceUri || this.getWorkspaceUri() !== expectedWorkspaceUri) {
            throw new Error('The active workspace changed before the mission could be updated.');
        }
        this.items = this.items.map(item => item.id === id ? { ...item, ...patch } : item);
        await this.enqueuePersist(expectedWorkspaceUri);
        this.render();
    }

    async setRunSnapshot(snapshot, expectedWorkspaceUri) {
        if (expectedWorkspaceUri && this.getWorkspaceUri() !== expectedWorkspaceUri) return;
        this.runSnapshots.set(snapshot.id, snapshot);
        this.render();
    }

    async runMission(itemId) {
        const item = this.items.find(candidate => candidate.id === itemId);
        const workspaceUri = this.getWorkspaceUri();
        if (!item || this.busyIds.has(itemId)) return;
        if (!workspaceUri) {
            this.status.textContent = 'Open one local project folder before running a mission.';
            return;
        }
        if (!this.runtimeAvailable) {
            this.status.textContent = 'The durable mission service is unavailable for this workspace.';
            return;
        }
        this.busyIds.add(itemId);
        this.render();
        let runId = item.runId;
        try {
            let snapshot = runId ? this.runSnapshots.get(runId) : undefined;
            if (!snapshot || TERMINAL_STATES.has(snapshot.status)) {
                runId = item.id + ':' + globalThis.crypto.randomUUID();
                await this.saveMissionPatch(item.id, { runId, sessionId: undefined, requestId: undefined, status: 'open' }, workspaceUri);
                snapshot = await this.runnerClient.createMission(runId, undefined, workspaceUri);
                await this.setRunSnapshot(snapshot, workspaceUri);
            }
            if (snapshot.status === 'paused') this.pausedRunIds.delete(runId);
            if (snapshot.status === 'created') {
                snapshot = await this.runnerClient.transitionMission(runId, 'planned', undefined, workspaceUri);
                await this.setRunSnapshot(snapshot, workspaceUri);
            }
            if (snapshot.status === 'planned' || snapshot.status === 'paused' || snapshot.status === 'waiting' || snapshot.status === 'replanning') {
                snapshot = await this.runnerClient.transitionMission(runId, 'running', undefined, workspaceUri);
                await this.setRunSnapshot(snapshot, workspaceUri);
            } else if (snapshot.status !== 'running') {
                throw new Error('This mission cannot be resumed from its current state: ' + snapshot.status + '.');
            }

            let session = item.sessionId ? await this.chatService.getOrRestoreSession(item.sessionId) : undefined;
            if (!session) session = this.chatService.createSession(ChatAgentLocation.Panel, { focus: true });
            BreezyWorkspaceBindings.bind(session.id, workspaceUri);
            const modelOverride = session.model.settings?.commonSettings?.modelId;
            const selectedModel = modelOverride
                ? await this.languageModelRegistry.getLanguageModel(modelOverride)
                : await this.languageModelRegistry.selectLanguageModel({
                    agent: 'Breezy',
                    purpose: 'chat',
                    identifier: 'default/universal'
                });
            if (!selectedModel || selectedModel.status.status !== 'ready') {
                throw new Error('No ready model is configured for the Breezy chat session.');
            }
            const taskKind = classifyMissionTask(item.title);
            await this.saveMissionPatch(item.id, {
                providerId: selectedModel.vendor || 'unknown',
                modelId: selectedModel.id,
                taskKind
            }, workspaceUri);
            if (item.sessionId && item.requestId && snapshot.status === 'running') {
                await this.chatService.cancelRequest(item.sessionId, item.requestId).catch(() => undefined);
            }
            this.chatService.setActiveSession(session.id, { focus: true });
            const invocation = await this.chatService.sendRequest(session.id, {
                text: '@Breezy ' + (item.sessionId
                    ? 'Continue the mission using the existing conversation and current workspace state: '
                    : 'Work on this mission in the active workspace: ') + item.title,
                displayText: item.title
            });
            if (!invocation) {
                throw new Error('The Breezy chat agent did not accept this mission.');
            }
            const request = await invocation.requestCompleted;
            await this.saveMissionPatch(item.id, { runId, sessionId: session.id, requestId: request.id }, workspaceUri);
            this.status.textContent = 'Mission running in the Breezy chat session. Review its changes before completion.';
            void invocation.responseCompleted.then(async response => {
                if (this.cancelledRunIds.has(runId) || this.pausedRunIds.has(runId)) return;
                if (this.getWorkspaceUri() !== workspaceUri) {
                    await this.pauseMissionForWorkspaceChange(item, workspaceUri);
                    return;
                }
                if (response.isError) {
                    const failed = await this.runnerClient.transitionMission(runId, 'failed', undefined, workspaceUri);
                    await this.setRunSnapshot(failed, workspaceUri);
                    this.status.textContent = 'Mission response failed. The run is saved for inspection.';
                } else {
                    const verifying = await this.runnerClient.transitionMission(runId, 'verifying', undefined, workspaceUri);
                    await this.setRunSnapshot(verifying, workspaceUri);
                    this.status.textContent = 'Breezy finished its response. Inspect the result, then mark it reviewed to complete the mission.';
                }
            }).catch(async error => {
                if (this.cancelledRunIds.has(runId) || this.pausedRunIds.has(runId)) return;
                try {
                    const failed = await this.runnerClient.transitionMission(runId, 'failed', undefined, workspaceUri);
                    await this.setRunSnapshot(failed, workspaceUri);
                } catch { /* Preserve the original response failure in the status. */ }
                this.status.textContent = error instanceof Error ? error.message : 'Mission response failed.';
            });
        } catch (error) {
            try {
                const current = runId ? this.runSnapshots.get(runId) : undefined;
                if (current && ['created', 'planned', 'running', 'paused', 'waiting', 'replanning', 'verifying'].includes(current.status)) {
                    const failed = await this.runnerClient.transitionMission(runId, 'failed', undefined, workspaceUri);
                    await this.setRunSnapshot(failed, workspaceUri);
                }
            } catch { /* Do not hide the operation error behind a secondary transition error. */ }
            this.status.textContent = error instanceof Error ? error.message : 'Could not start this mission.';
        } finally {
            this.busyIds.delete(itemId);
            this.render();
        }
    }

    async cancelMission(itemId) {
        const item = this.items.find(candidate => candidate.id === itemId);
        const workspaceUri = this.getWorkspaceUri();
        if (!item || this.busyIds.has(itemId) || !item.runId || !this.runtimeAvailable || !workspaceUri) return;
        this.busyIds.add(itemId);
        this.cancelledRunIds.add(item.runId);
        this.render();
        try {
            if (item.sessionId && item.requestId) {
                await this.chatService.cancelRequest(item.sessionId, item.requestId);
            }
            const snapshot = await this.runnerClient.transitionMission(item.runId, 'cancelled', undefined, workspaceUri);
            await this.setRunSnapshot(snapshot, workspaceUri);
            this.status.textContent = 'Mission cancelled and its lifecycle event saved.';
        } catch (error) {
            this.status.textContent = error instanceof Error ? error.message : 'Could not cancel mission.';
        } finally {
            this.busyIds.delete(itemId);
            this.render();
        }
    }

    async viewTranscript(itemId) {
        const item = this.items.find(candidate => candidate.id === itemId);
        const workspaceUri = this.getWorkspaceUri();
        if (!item?.runId || !workspaceUri) return;
        try {
            const messages = await this.runnerClient.listMissionTranscript(item.runId, workspaceUri);
            if (this.getWorkspaceUri() !== workspaceUri) return;
            const row = [...this.list.children].find(element => element.dataset.missionId === itemId);
            if (!row) return;
            const existing = row.querySelector('.breezy-mission-transcript');
            if (existing) { existing.remove(); return; }
            const details = document.createElement('details');
            details.className = 'breezy-mission-transcript';
            details.open = true;
            const summary = document.createElement('summary');
            summary.textContent = 'Conversation (' + messages.length + ' messages)';
            const transcript = document.createElement('ol');
            for (const message of messages) {
                const entry = document.createElement('li');
                const role = document.createElement('strong');
                role.textContent = message.role + ': ';
                const body = document.createElement('span');
                body.textContent = message.content;
                entry.append(role, body);
                transcript.appendChild(entry);
            }
            details.append(summary, transcript);
            row.appendChild(details);
        } catch (error) {
            this.status.textContent = error instanceof Error ? error.message : 'Could not load the mission transcript.';
        }
    }

    async verifyMission(itemId) {
        const item = this.items.find(candidate => candidate.id === itemId);
        const workspaceUri = this.getWorkspaceUri();
        const snapshot = item?.runId ? this.runSnapshots.get(item.runId) : undefined;
        if (!item || !snapshot || snapshot.status !== 'verifying' || this.busyIds.has(itemId) || !this.runtimeAvailable || !workspaceUri) return;
        this.busyIds.add(itemId);
        this.render();
        try {
            const now = new Date().toISOString();
            const completed = await this.runnerClient.completeMissionReview(item.runId, {
                id: globalThis.crypto.randomUUID(),
                kind: 'review',
                summary: 'User reviewed the mission output and workspace changes.',
                recordedAt: now
            }, workspaceUri);
            await this.setRunSnapshot(completed, workspaceUri);
            await this.saveMissionPatch(item.id, { status: 'done' }, workspaceUri);
            if (item.providerId && item.modelId && item.taskKind) {
                try {
                    await this.runnerClient.recordMissionReviewOutcome(item.runId, {
                        id: globalThis.crypto.randomUUID(),
                        providerId: item.providerId,
                        modelId: item.modelId,
                        taskKind: item.taskKind,
                        succeeded: true,
                        verified: true,
                        recordedAt: now
                    }, workspaceUri);
                    this.status.textContent = 'Mission reviewed and completed. This verified result was added to the model calibration history.';
                } catch {
                    this.status.textContent = 'Mission completed with a review record. Model calibration could not save this sample.';
                }
            } else {
                this.status.textContent = 'Mission marked complete with an explicit user review record.';
            }
        } catch (error) {
            this.status.textContent = error instanceof Error ? error.message : 'Could not verify mission.';
        } finally {
            this.busyIds.delete(itemId);
            this.render();
        }
    }

    render() {
        this.list.replaceChildren();
        for (const item of this.items) {
            const snapshot = item.runId ? this.runSnapshots.get(item.runId) : undefined;
            const state = snapshot?.status ?? (item.status === 'done' ? 'completed' : 'not started');
            const row = document.createElement('article');
            row.className = 'breezy-mission-row';
            row.dataset.missionId = item.id;
            const details = document.createElement('div');
            details.className = 'breezy-mission-details';
            const title = document.createElement('strong');
            title.textContent = item.title;
            const stateLabel = document.createElement('span');
            stateLabel.className = 'breezy-mission-state';
            stateLabel.textContent = state;
            details.append(title, stateLabel);
            const actions = document.createElement('div');
            actions.className = 'breezy-mission-actions';
            const busy = this.busyIds.has(item.id);
            const action = (label, handler, disabled = false) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = label;
                button.disabled = busy || disabled || !this.runtimeAvailable;
                button.addEventListener('click', () => { void handler(item.id); });
                actions.appendChild(button);
            };
            if (item.runId) action('View transcript', id => this.viewTranscript(id), false);
            if (state === 'running') action('Cancel', id => this.cancelMission(id));
            else if (state === 'verifying') action('Mark reviewed', id => this.verifyMission(id));
            else if (['paused', 'waiting', 'replanning'].includes(state)) action('Resume', id => this.runMission(id));
            else if (state !== 'completed') action(state === 'failed' || state === 'cancelled' ? 'Run again' : 'Start', id => this.runMission(id));
            row.append(details, actions);
            this.list.appendChild(row);
        }
    }
}

inject(WorkspaceService)(BreezyMissionsWidget, undefined, 0);
inject(FileService)(BreezyMissionsWidget, undefined, 1);
inject(ChatService)(BreezyMissionsWidget, undefined, 2);
inject(BreezyRunnerClient)(BreezyMissionsWidget, undefined, 3);
inject(LanguageModelRegistry)(BreezyMissionsWidget, undefined, 4);
injectable()(BreezyMissionsWidget);
