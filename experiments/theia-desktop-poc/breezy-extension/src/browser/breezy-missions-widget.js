import { inject, injectable } from '@theia/core/shared/inversify';
import { Widget } from '@theia/core/lib/browser';
import { FileService } from '@theia/filesystem/lib/browser/file-service';
import { WorkspaceService } from '@theia/workspace/lib/browser/workspace-service';
import { ChatAgentLocation, ChatService } from '@theia/ai-chat/lib/common';
import { LanguageModelRegistry } from '@theia/ai-core/lib/common';
import { PreferenceService } from '@theia/core/lib/common/preferences';
import { BreezyRunnerClient } from '../common/breezy-runner-protocol.js';
import { BreezyWorkspaceBindings, getWorkspaceIdentity } from './breezy-workspace-binding.js';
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

    constructor(workspaceService, fileService, chatService, runnerClient, languageModelRegistry, preferenceService) {
        super();
        this.workspaceService = workspaceService;
        this.fileService = fileService;
        this.chatService = chatService;
        this.runnerClient = runnerClient;
        this.languageModelRegistry = languageModelRegistry;
        this.preferenceService = preferenceService;
        this.items = [];
        this.runSnapshots = new Map();
        this.runDetails = new Map();
        this.runTranscripts = new Map();
        this.runtimeAvailable = false;
        this.currentWorkspaceUri = undefined;
        this.pausedRunIds = new Set();
        this.cancelledRunIds = new Set();
        this.writeQueue = Promise.resolve();
        this.loadRevision = 0;
        this.busyIds = new Set();
        this.approvals = [];
        this.unresolvedDispatches = [];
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
        this.projectSelect = document.createElement('select');
        this.projectSelect.className = 'breezy-missions-project-select';
        this.projectSelect.setAttribute('aria-label', 'Project for this mission');
        this.projectSelect.addEventListener('change', () => {
            void this.selectProject(this.projectSelect.value || undefined);
        });
        this.form.append(this.projectSelect, this.input, this.submit);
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
        this.recoverySection = document.createElement('section');
        this.recoverySection.className = 'breezy-mission-recovery';
        this.content.appendChild(this.recoverySection);
        this.list = document.createElement('div');
        this.list.className = 'breezy-missions-list';
        this.content.appendChild(this.list);
        this.node.appendChild(this.content);

        this.workspaceListener = this.workspaceService.onWorkspaceChanged(() => { void this.handleWorkspaceChange(); });
        this.disposed.connect(() => this.workspaceListener.dispose());
        this.preferenceListener = this.preferenceService.onPreferenceChanged(event => {
            if (event.preferenceName === 'breezy.workspace.repositoryMode') void this.applyRepositoryModeChange();
        });
        this.disposed.connect(() => this.preferenceListener.dispose());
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
                if (snapshot?.status === 'running' || snapshot?.status === 'waiting') {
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
            await this.runnerClient.pauseMission(item.runId, workspaceUri);
        } catch {
            this.pausedRunIds.delete(item.runId);
            // A process restart also recovers any durable run left in running state.
        }
    }

    async applyRepositoryModeChange() {
        this.refreshProjectOptions();
        await this.selectProject(this.selectedProjectUri);
    }

    async selectProject(nextWorkspaceUri) {
        const previousWorkspaceUri = this.currentWorkspaceUri;
        if (previousWorkspaceUri && previousWorkspaceUri !== nextWorkspaceUri) {
            for (const item of this.items) {
                const snapshot = item.runId ? this.runSnapshots.get(item.runId) : undefined;
                if (snapshot?.status === 'running' || snapshot?.status === 'waiting') {
                    await this.pauseMissionForWorkspaceChange(item, previousWorkspaceUri);
                }
            }
        }
        this.selectedProjectUri = nextWorkspaceUri;
        await this.load();
    }

    refreshProjectOptions() {
        const localRoots = this.workspaceService.tryGetRoots().filter(root => root.resource.scheme === 'file');
        const roots = this.preferenceService.get('breezy.workspace.repositoryMode', 'multiple') === 'multiple' ? localRoots : localRoots.slice(0, 1);
        const previous = this.selectedProjectUri || this.projectSelect.value;
        this.projectSelect.replaceChildren();
        for (const root of roots) {
            const option = document.createElement('option');
            option.value = root.resource.toString();
            option.textContent = root.name || root.resource.path.base;
            option.title = root.resource.toString();
            this.projectSelect.appendChild(option);
        }
        const selected = roots.find(root => root.resource.toString() === previous) || roots[0];
        this.selectedProjectUri = selected?.resource.toString();
        this.projectSelect.value = this.selectedProjectUri || '';
        this.projectSelect.hidden = roots.length < 2;
        return roots;
    }

    getWorkspaceUri() {
        const roots = this.workspaceService.tryGetRoots().filter(root => root.resource.scheme === 'file');
        const selected = roots.find(root => root.resource.toString() === this.selectedProjectUri) || roots[0];
        return selected?.resource.toString();
    }

    getStoreUri() {
        const root = this.workspaceService.tryGetRoots().find(item => item.resource.toString() === this.getWorkspaceUri());
        if (!root || root.resource.scheme !== 'file') return undefined;
        return root.resource.resolve('.breezy').resolve(STORE_NAME);
    }

    async load() {
        const revision = ++this.loadRevision;
        this.refreshProjectOptions();
        const uri = this.getStoreUri();
        const workspaceUri = this.getWorkspaceUri();
        const previousWorkspaceUri = this.currentWorkspaceUri;
        this.currentWorkspaceUri = workspaceUri;
        if (previousWorkspaceUri !== workspaceUri) {
            this.approvals = [];
            this.unresolvedDispatches = [];
            this.renderApprovals();
            this.renderRecoveryActions();
        }
        if (!uri || !workspaceUri) {
            this.items = [];
            this.runSnapshots.clear();
            this.runDetails.clear();
            this.runTranscripts.clear();
            this.approvals = [];
            this.unresolvedDispatches = [];
            this.runtimeAvailable = false;
            this.renderApprovals();
            this.renderRecoveryActions();
            this.status.textContent = this.workspaceService.tryGetRoots().length
                ? 'Select a local project folder to use its mission list.'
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
                this.runDetails.clear();
                this.runTranscripts.clear();
                const detailRuns = runs.filter(run => ['verifying', 'waiting', 'failed', 'completed', 'paused', 'cancelled'].includes(run.status));
                const details = await Promise.all(detailRuns.map(run => this.runnerClient.getMissionDetails(run.id, workspaceUri).catch(() => undefined)));
                detailRuns.forEach((run, index) => { if (details[index]) this.runDetails.set(run.id, details[index]); });
                const transcripts = await Promise.all(detailRuns.map(run => this.runnerClient.listMissionTranscript(run.id, workspaceUri).catch(() => undefined)));
                detailRuns.forEach((run, index) => { if (transcripts[index]) this.runTranscripts.set(run.id, transcripts[index]); });
                this.unresolvedDispatches = await this.runnerClient.listUnresolvedToolDispatches(workspaceUri).catch(() => []);
                this.renderRecoveryActions();
                this.runtimeAvailable = true;
                this.status.textContent = this.unresolvedDispatches.length
                    ? 'Recovered mission state. ' + this.unresolvedDispatches.length + ' tool dispatch(es) have uncertain outcomes; they will not be replayed automatically.'
                    : 'Missions and lifecycle states loaded from this project.';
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

    async persist(uri, snapshot) {
        if (!uri) throw new Error('Select a local project folder before saving missions.');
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
            this.status.textContent = 'Select a local project folder before adding a mission.';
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
            this.status.textContent = 'Select a local project folder before running a mission.';
            return;
        }
        if (!this.runtimeAvailable) {
            this.status.textContent = 'The durable mission service is unavailable for this workspace.';
            return;
        }
        this.busyIds.add(itemId);
        this.render();
        let runId = item.id + ':' + globalThis.crypto.randomUUID();
        try {
            const session = item.sessionId ? await this.chatService.getOrRestoreSession(item.sessionId) : undefined;
            const activeSession = session || this.chatService.createSession(ChatAgentLocation.Panel, { focus: true });
            BreezyWorkspaceBindings.bind(activeSession.id, getWorkspaceIdentity(this.workspaceService));
            BreezyWorkspaceBindings.setProject(activeSession.id, workspaceUri);
            const modelOverride = activeSession.model.settings?.commonSettings?.modelId;
            const selectedModel = modelOverride
                ? await this.languageModelRegistry.getLanguageModel(modelOverride)
                : await this.languageModelRegistry.selectLanguageModel({
                    agent: 'Breezy',
                    purpose: 'chat',
                    identifier: 'default/universal'
                });
            if (!selectedModel || selectedModel.status.status !== 'ready') {
                throw new Error('No ready model is configured for this Breezy chat session. No fallback was used.');
            }
            const taskKind = classifyMissionTask(item.title);
            await this.saveMissionPatch(item.id, {
                runId, sessionId: activeSession.id, requestId: undefined,
                providerId: selectedModel.vendor || 'unknown',
                modelId: selectedModel.id, taskKind, status: 'running'
            }, workspaceUri);
            this.chatService.setActiveSession(activeSession.id, { focus: true });
            const started = await this.runnerClient.startMission({
                runId, missionId: item.id, title: item.title,
                objective: [item.title, item.recoveryNotes ? 'Recovery context: ' + item.recoveryNotes : ''].filter(Boolean).join('\n\n'),
                modelId: selectedModel.id, sessionId: activeSession.id,
                agentsPerProject: this.preferenceService.get('breezy.workspace.agentsPerProject', 'multiple'),
                agentContext: this.preferenceService.get('breezy.workspace.agentContext', 'isolated'),
                executionMode: this.preferenceService.get('breezy.workspace.executionMode', 'sequential')
            }, workspaceUri);
            if (item.recoveryNotes) await this.saveMissionPatch(item.id, { recoveryNotes: undefined }, workspaceUri);
            const runs = await this.runnerClient.listMissions(workspaceUri);
            const snapshot = runs.find(run => run.id === started.runId);
            if (snapshot) await this.setRunSnapshot(snapshot, workspaceUri);
            this.status.textContent = 'Core is running this mission with the exact selected model. Each workspace write or diagnostic command will request one-time approval.';
            void this.pollMission(runId, workspaceUri);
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

    async refreshApprovals() {
        const workspaceUri = this.getWorkspaceUri();
        if (!workspaceUri || !this.runtimeAvailable) {
            this.approvals = [];
            this.renderApprovals();
            return;
        }
        try {
            this.approvals = await this.runnerClient.listPendingApprovals(workspaceUri);
            if (this.getWorkspaceUri() === workspaceUri) this.renderApprovals();
        } catch { /* Core times out and denies unanswered approvals. */ }
    }

    async resolveApproval(id, approved) {
        const workspaceUri = this.getWorkspaceUri();
        if (!workspaceUri) return;
        try {
            await this.runnerClient.resolveApproval(id, approved, workspaceUri);
            await this.refreshApprovals();
            this.status.textContent = approved ? 'Operation approved once.' : 'Operation denied.';
        } catch (error) {
            this.status.textContent = error instanceof Error ? error.message : 'Could not resolve approval.';
        }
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
            approve.type = 'button';
            approve.textContent = 'Approve once';
            approve.addEventListener('click', () => { void this.resolveApproval(request.id, true); });
            const deny = document.createElement('button');
            deny.type = 'button';
            deny.textContent = 'Deny';
            deny.addEventListener('click', () => { void this.resolveApproval(request.id, false); });
            row.append(description, approve, deny);
            this.approvalSection.appendChild(row);
        }
    }

    async pollMission(runId, workspaceUri) {
        for (let attempt = 0; attempt < 180; attempt++) {
            await new Promise(resolve => setTimeout(resolve, 1000));
            if (this.getWorkspaceUri() !== workspaceUri) return;
            await this.refreshApprovals();
            const runs = await this.runnerClient.listMissions(workspaceUri);
            this.unresolvedDispatches = await this.runnerClient.listUnresolvedToolDispatches(workspaceUri).catch(() => this.unresolvedDispatches);
            this.renderRecoveryActions();
            const snapshot = runs.find(run => run.id === runId);
            if (!snapshot) return;
            const details = await this.runnerClient.getMissionDetails(runId, workspaceUri).catch(() => undefined);
            if (details) this.runDetails.set(runId, details);
            const transcript = await this.runnerClient.listMissionTranscript(runId, workspaceUri).catch(() => undefined);
            if (transcript) this.runTranscripts.set(runId, transcript);
            this.runSnapshots.set(runId, snapshot);
            this.render();
            if (['verifying', 'waiting', 'completed', 'failed', 'cancelled', 'paused'].includes(snapshot.status)) {
                this.status.textContent = snapshot.status === 'verifying'
                    ? 'Core produced verification evidence. Inspect the result, then explicitly mark it reviewed.'
                    : snapshot.status === 'waiting'
                        ? 'Breezy needs your answer before continuing.'
                        : 'Mission state: ' + snapshot.status + '.';
                return;
            }
        }
        this.status.textContent = 'Mission is still running. Its durable state remains available in this project.';
    }

    renderRecoveryActions() {
        this.recoverySection.replaceChildren();
        if (!this.unresolvedDispatches.length) return;
        const heading = document.createElement('h3');
        heading.textContent = 'Interrupted operations need review';
        this.recoverySection.appendChild(heading);
        for (const dispatch of this.unresolvedDispatches) {
            const row = document.createElement('article');
            row.className = 'breezy-mission-recovery-item';
            const description = document.createElement('p');
            description.textContent = dispatch.tool + ' · ' + dispatch.callId + ' · inspect the workspace before deciding.';
            const applied = document.createElement('button');
            applied.type = 'button';
            applied.textContent = 'Already applied';
            applied.addEventListener('click', () => { void this.reconcileDispatch(dispatch, 'applied'); });
            const notApplied = document.createElement('button');
            notApplied.type = 'button';
            notApplied.textContent = 'Not applied';
            notApplied.addEventListener('click', () => { void this.reconcileDispatch(dispatch, 'not_applied'); });
            row.append(description, applied, notApplied);
            this.recoverySection.appendChild(row);
        }
    }

    async reconcileDispatch(dispatch, outcome) {
        const item = this.items.find(candidate => candidate.runId === dispatch.runId);
        const workspaceUri = this.getWorkspaceUri();
        if (!item || !workspaceUri || this.busyIds.has(item.id)) return;
        this.busyIds.add(item.id);
        this.render();
        try {
            await this.runnerClient.reconcileToolDispatch(dispatch.runId, dispatch.callId, outcome, workspaceUri);
            const note = outcome === 'applied'
                ? 'Interrupted ' + dispatch.tool + ' operation was confirmed applied. Inspect current state and do not repeat it blindly.'
                : 'Interrupted ' + dispatch.tool + ' operation was confirmed not applied. Reconsider it only after checking current state.';
            await this.saveMissionPatch(item.id, { recoveryNotes: [item.recoveryNotes, note].filter(Boolean).join('\\n') }, workspaceUri);
            this.unresolvedDispatches = await this.runnerClient.listUnresolvedToolDispatches(workspaceUri);
            this.renderRecoveryActions();
            this.status.textContent = 'Recovery decision saved. The next attempt will inspect the current workspace before acting.';
        } catch (error) {
            this.status.textContent = error instanceof Error ? error.message : 'Could not reconcile the interrupted operation.';
        } finally {
            this.busyIds.delete(item.id);
            this.render();
        }
    }

    async resumeAfterRestart(itemId) {
        const item = this.items.find(candidate => candidate.id === itemId);
        const workspaceUri = this.getWorkspaceUri();
        if (!item?.runId || !item.modelId || !item.sessionId || !workspaceUri || this.busyIds.has(itemId)) return;
        const uncertain = this.unresolvedDispatches.some(dispatch => dispatch.runId === item.runId);
        if (uncertain) {
            this.status.textContent = 'Inspect and reconcile every interrupted operation before resuming this mission.';
            return;
        }
        this.busyIds.add(itemId);
        this.render();
        try {
            const session = await this.chatService.getOrRestoreSession(item.sessionId);
            if (!session || session.id !== item.sessionId) {
                throw new Error('The original chat session could not be restored. The mission was not resumed.');
            }
            const model = await this.languageModelRegistry.getLanguageModel(item.modelId);
            if (!model || model.id !== item.modelId || model.status?.status !== 'ready') {
                throw new Error('The original selected model is unavailable or not ready. No substitute was selected.');
            }
            BreezyWorkspaceBindings.bind(session.id, getWorkspaceIdentity(this.workspaceService));
            BreezyWorkspaceBindings.setProject(session.id, workspaceUri);
            this.chatService.setActiveSession(session.id, { focus: true });
            await this.runnerClient.resumeMissionAfterRestart({
                runId: item.runId, missionId: item.id, title: item.title,
                objective: item.title, modelId: item.modelId, sessionId: item.sessionId
            }, workspaceUri);
            this.status.textContent = 'Mission resumed from its durable transcript using the original model and session.';
            void this.pollMission(item.runId, workspaceUri);
        } catch (error) {
            this.status.textContent = error instanceof Error ? error.message : 'Could not recover this mission.';
        } finally {
            this.busyIds.delete(itemId);
            this.render();
        }
    }

    async answerMission(itemId) {
        const item = this.items.find(candidate => candidate.id === itemId);
        const workspaceUri = this.getWorkspaceUri();
        if (!item?.runId || !workspaceUri || this.busyIds.has(itemId)) return;
        const question = this.runDetails.get(item.runId)?.question;
        const answer = window.prompt(question || 'Breezy needs your input to continue this mission:');
        if (answer === null || !answer.trim()) return;
        this.busyIds.add(itemId);
        this.render();
        try {
            await this.runnerClient.resumeMission(item.runId, answer, workspaceUri);
            void this.pollMission(item.runId, workspaceUri);
        } catch (error) {
            this.status.textContent = error instanceof Error ? error.message : 'Could not resume the mission.';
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
            const snapshot = await this.runnerClient.cancelMission(item.runId, workspaceUri);
            await this.setRunSnapshot(snapshot, workspaceUri);
            this.status.textContent = 'Mission cancelled and its lifecycle event saved.';
        } catch (error) {
            this.status.textContent = error instanceof Error ? error.message : 'Could not cancel mission.';
        } finally {
            this.busyIds.delete(itemId);
            this.render();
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
            const completed = await this.runnerClient.reviewMission(item.runId, 'User reviewed the verified mission result.', workspaceUri);
            const reviewEvidence = completed.evidence?.find(evidence => evidence.kind === 'review');
            const now = reviewEvidence?.recordedAt || new Date().toISOString();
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
            const details = document.createElement('div');
            details.className = 'breezy-mission-details';
            const title = document.createElement('strong');
            title.textContent = item.title;
            const stateLabel = document.createElement('span');
            stateLabel.className = 'breezy-mission-state';
            stateLabel.textContent = state;
            details.append(title, stateLabel);
            const runDetails = item.runId ? this.runDetails.get(item.runId) : undefined;
            const detailText = runDetails?.summary || runDetails?.question || runDetails?.error;
            if (detailText) {
                const summary = document.createElement('p');
                summary.className = 'breezy-mission-summary';
                summary.textContent = detailText;
                details.appendChild(summary);
            }
            const transcript = item.runId ? this.runTranscripts.get(item.runId) : undefined;
            if (Array.isArray(transcript) && transcript.length) {
                const disclosure = document.createElement('details');
                disclosure.className = 'breezy-mission-transcript';
                const label = document.createElement('summary');
                label.textContent = 'Conversation transcript · ' + transcript.length + ' messages';
                disclosure.appendChild(label);
                for (const message of transcript.slice(-50)) {
                    const line = document.createElement('p');
                    line.className = 'breezy-mission-transcript-message';
                    const role = document.createElement('strong');
                    role.textContent = message.role;
                    const content = document.createElement('span');
                    content.textContent = message.content.length > 3000 ? message.content.slice(0, 3000) + '…' : message.content;
                    line.append(role, content);
                    disclosure.appendChild(line);
                }
                details.appendChild(disclosure);
            }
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
            if (state === 'running') action('Cancel', id => this.cancelMission(id));
            else if (state === 'verifying') action('Mark reviewed', id => this.verifyMission(id));
            else if (state === 'paused') {
                const uncertain = this.unresolvedDispatches.some(dispatch => dispatch.runId === item.runId);
                if (!uncertain && item.modelId && item.sessionId) action('Resume after restart', id => this.resumeAfterRestart(id));
                if (!uncertain) action('Start new attempt', id => this.runMission(id));
            } else if (state === 'waiting') action('Answer', id => this.answerMission(id));
            else if (state === 'replanning') action('Inspect', id => this.load(), true);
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
inject(PreferenceService)(BreezyMissionsWidget, undefined, 5);
injectable()(BreezyMissionsWidget);
