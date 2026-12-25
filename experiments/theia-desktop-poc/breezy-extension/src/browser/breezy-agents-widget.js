import { inject, injectable } from '@theia/core/shared/inversify';
import { Widget } from '@theia/core/lib/browser';
import { CommandRegistry } from '@theia/core/lib/common';
import { WorkspaceService } from '@theia/workspace/lib/browser/workspace-service';
import { LanguageModelRegistry } from '@theia/ai-core/lib/common';
import { BreezyRunnerClient } from '../common/breezy-runner-protocol.js';
import { PreferenceService } from '@theia/core/lib/common/preferences';

export class BreezyAgentsWidget extends Widget {
    static ID = 'breezy.agents';

    constructor(workspaceService, languageModelRegistry, runnerClient, commandRegistry, preferenceService) {
        super();
        this.workspaceService = workspaceService;
        this.languageModelRegistry = languageModelRegistry;
        this.runnerClient = runnerClient;
        this.commandRegistry = commandRegistry;
        this.preferenceService = preferenceService;
        this.modelProfileRevision = 0;
        this.id = BreezyAgentsWidget.ID;
        this.title.label = 'Agents';
        this.title.caption = 'Agent workspace and model adaptation';
        this.title.closable = true;
        this.node.classList.add('breezy-agents-widget');

        this.content = document.createElement('main');
        this.content.className = 'breezy-agents-content';

        const header = document.createElement('header');
        header.className = 'breezy-agents-header';
        const titleGroup = document.createElement('div');
        const eyebrow = document.createElement('div');
        eyebrow.className = 'breezy-agents-eyebrow';
        eyebrow.textContent = 'COLLABORATION';
        const heading = document.createElement('h1');
        heading.textContent = 'Agent workspace';
        const intro = document.createElement('p');
        intro.textContent = 'Chat with Breezy, inspect its model strategy, and keep mission controls under your direction.';
        titleGroup.append(eyebrow, heading, intro);
        this.runtimeBadge = document.createElement('span');
        this.runtimeBadge.className = 'breezy-agents-runtime';
        this.runtimeBadge.textContent = 'Checking model';
        header.append(titleGroup, this.runtimeBadge);
        this.content.appendChild(header);

        this.layout = document.createElement('div');
        this.layout.className = 'breezy-agents-layout';
        this.content.appendChild(this.layout);

        this.roster = document.createElement('section');
        this.roster.className = 'breezy-agents-roster';
        this.layout.appendChild(this.roster);
        const rosterTitle = document.createElement('h2');
        rosterTitle.textContent = 'Mission agents';
        const rosterEmpty = document.createElement('div');
        rosterEmpty.className = 'breezy-agents-empty';
        const emptyMark = document.createElement('div');
        emptyMark.className = 'breezy-agents-empty-mark';
        emptyMark.textContent = '—';
        const emptyTitle = document.createElement('strong');
        emptyTitle.textContent = 'No mission agents running';
        const emptyText = document.createElement('p');
        emptyText.textContent = 'The chat assistant is available. Individual mission runs are tracked in Missions; this panel lists separately managed worker agents.';
        rosterEmpty.append(emptyMark, emptyTitle, emptyText);
        this.roster.append(rosterTitle, rosterEmpty);

        this.center = document.createElement('section');
        this.center.className = 'breezy-agents-center';
        this.layout.appendChild(this.center);

        const conversationHeader = document.createElement('div');
        conversationHeader.className = 'breezy-agents-conversation-header';
        const conversationTitle = document.createElement('div');
        const conversationHeading = document.createElement('h2');
        conversationHeading.textContent = 'Task brief';
        const conversationNote = document.createElement('span');
        conversationNote.textContent = 'Draft only · not sent';
        conversationTitle.append(conversationHeading, conversationNote);
        conversationHeader.appendChild(conversationTitle);
        this.center.appendChild(conversationHeader);

        this.modelProfile = document.createElement('section');
        this.modelProfile.className = 'breezy-agents-model-profile';
        const modelHeader = document.createElement('div');
        modelHeader.className = 'breezy-agents-model-header';
        const modelTitle = document.createElement('h3');
        modelTitle.textContent = 'MODEL ADAPTATION';
        this.modelState = document.createElement('span');
        this.modelState.className = 'breezy-agents-model-state';
        this.modelState.textContent = 'Loading';
        this.modelRefresh = document.createElement('button');
        this.modelRefresh.type = 'button';
        this.modelRefresh.className = 'breezy-agents-model-refresh';
        this.modelRefresh.textContent = 'Refresh';
        this.modelRefresh.addEventListener('click', () => { void this.refreshModelProfile(); });
        modelHeader.append(modelTitle, this.modelState, this.modelRefresh);
        this.modelName = document.createElement('strong');
        this.modelName.className = 'breezy-agents-model-name';
        this.modelName.textContent = 'Resolving selected model…';
        this.modelStrategy = document.createElement('p');
        this.modelStrategy.className = 'breezy-agents-model-strategy';
        this.modelDetails = document.createElement('p');
        this.modelDetails.className = 'breezy-agents-model-details';
        this.modelProfile.append(modelHeader, this.modelName, this.modelStrategy, this.modelDetails);
        this.center.appendChild(this.modelProfile);

        const workspaceContext = document.createElement('div');
        workspaceContext.className = 'breezy-agents-context';
        this.contextValue = document.createElement('span');
        this.projectSelect = document.createElement('select');
        this.projectSelect.className = 'breezy-agents-project-select';
        this.projectSelect.setAttribute('aria-label', 'Project for model adaptation');
        this.projectSelect.addEventListener('change', () => { void this.refreshModelProfile(); });
        workspaceContext.append(this.contextValue, this.projectSelect);
        this.center.appendChild(workspaceContext);

        this.prompt = document.createElement('textarea');
        this.prompt.className = 'breezy-agents-prompt';
        this.prompt.maxLength = 12000;
        this.prompt.placeholder = 'Describe the outcome you want, constraints to respect, and how success should be verified…';
        this.prompt.setAttribute('aria-label', 'Task brief draft');
        this.center.appendChild(this.prompt);

        const composerFooter = document.createElement('div');
        composerFooter.className = 'breezy-agents-composer-footer';
        const draftNote = document.createElement('span');
        draftNote.textContent = 'Your draft stays in this window. It is not sent to an agent.';
        this.copyButton = document.createElement('button');
        this.copyButton.type = 'button';
        this.copyButton.textContent = 'Copy task brief';
        this.copyButton.addEventListener('click', () => { void this.copyDraft(); });
        composerFooter.append(draftNote, this.copyButton);
        this.center.appendChild(composerFooter);

        this.controls = document.createElement('section');
        this.controls.className = 'breezy-agents-controls';
        this.layout.appendChild(this.controls);
        const controlsTitle = document.createElement('h2');
        controlsTitle.textContent = 'Mission workspace';
        this.controls.appendChild(controlsTitle);
        this.createNavigationAction('Open Missions', 'breezy.missions.toggle');
        this.createNavigationAction('Open Activity', 'breezy.activity.toggle');
        const controlNote = document.createElement('p');
        controlNote.textContent = 'Start, cancel, resume, and review individual runs in Missions. This panel does not invent a separate agent process roster.';
        this.controls.appendChild(controlNote);

        this.status = document.createElement('p');
        this.status.className = 'breezy-agents-status';
        this.status.setAttribute('role', 'status');
        this.content.appendChild(this.status);
        this.node.appendChild(this.content);

        this.workspaceListener = this.workspaceService.onWorkspaceChanged(() => {
            this.updateContext();
            void this.refreshModelProfile();
        });
        this.disposed.connect(() => this.workspaceListener.dispose());
        this.preferenceListener = this.preferenceService.onPreferenceChanged(event => {
            if (event.preferenceName === 'breezy.workspace.repositoryMode') {
                this.updateContext();
                void this.refreshModelProfile();
            }
        });
        this.disposed.connect(() => this.preferenceListener.dispose());
        this.updateContext();
        void this.refreshModelProfile();
    }

    createNavigationAction(label, commandId) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.addEventListener('click', async () => {
            button.disabled = true;
            try {
                await this.commandRegistry.executeCommand(commandId);
            } catch (error) {
                this.status.textContent = error instanceof Error ? error.message : 'This view is unavailable.';
            } finally {
                button.disabled = false;
            }
        });
        this.controls.appendChild(button);
    }

    updateContext() {
        const roots = this.workspaceService.tryGetRoots();
        const availableRoots = roots.filter(root => root.resource.scheme === 'file');
        const localRoots = this.preferenceService.get('breezy.workspace.repositoryMode', 'multiple') === 'multiple' ? availableRoots : availableRoots.slice(0, 1);
        const previous = this.projectSelect.value;
        this.projectSelect.replaceChildren();
        for (const root of localRoots) {
            const option = document.createElement('option');
            option.value = root.resource.toString();
            option.textContent = root.name || root.resource.path.base || root.resource.toString();
            option.title = root.resource.toString();
            this.projectSelect.appendChild(option);
        }
        const selected = localRoots.find(root => root.resource.toString() === previous) || localRoots[0];
        this.projectSelect.value = selected?.resource.toString() || '';
        this.projectSelect.hidden = localRoots.length < 2;
        this.contextValue.textContent = roots.length
            ? 'Workspace: ' + roots.map(root => root.name || root.resource.toString()).join(', ')
            : 'No project folder open';
    }

    async refreshModelProfile() {
        const revision = ++this.modelProfileRevision;
        const availableRoots = this.workspaceService.tryGetRoots().filter(root => root.resource.scheme === 'file');
        const roots = this.preferenceService.get('breezy.workspace.repositoryMode', 'multiple') === 'multiple' ? availableRoots : availableRoots.slice(0, 1);
        const selectedRoot = roots.find(root => root.resource.toString() === this.projectSelect.value) || roots[0];
        if (!selectedRoot) {
            this.runtimeBadge.textContent = 'Project required';
            this.modelState.textContent = 'Not available';
            this.modelName.textContent = 'Open a local project folder';
            this.modelStrategy.textContent = 'Breezy needs a local project to load its model-performance profile.';
            this.modelDetails.textContent = 'No model performance or task history is inferred across projects.';
            return;
        }

        this.runtimeBadge.textContent = 'Resolving model';
        this.modelState.textContent = 'Checking';
        try {
            const model = await this.languageModelRegistry.selectLanguageModel({
                agent: 'Breezy',
                purpose: 'chat',
                identifier: 'default/universal'
            });
            if (revision !== this.modelProfileRevision) return;
            if (!model || model.status.status !== 'ready') {
                this.runtimeBadge.textContent = 'Model unavailable';
                this.modelState.textContent = 'Not ready';
                this.modelName.textContent = 'No ready chat model configured';
                this.modelStrategy.textContent = 'Configure a model for the Breezy agent in Theia AI settings.';
                this.modelDetails.textContent = 'Breezy does not guess a model or invent capability scores.';
                return;
            }

            const modelDescriptor = {
                providerId: model.vendor || 'unknown',
                modelId: model.id,
                ...(Number.isSafeInteger(model.maxInputTokens) && model.maxInputTokens > 0
                    ? { contextWindowTokens: model.maxInputTokens } : {}),
                ...(Number.isSafeInteger(model.maxOutputTokens) && model.maxOutputTokens > 0
                    ? { maxOutputTokens: model.maxOutputTokens } : {})
            };
            const adaptation = await this.runnerClient.getModelAdaptation({
                model: modelDescriptor,
                taskKind: 'analysis',
                complexity: 'medium',
                requestedToolUse: true
            }, selectedRoot.resource.toString());
            if (revision !== this.modelProfileRevision) return;

            this.runtimeBadge.textContent = 'Chat model ready';
            this.modelState.textContent = adaptation.reliability.confidence === 'insufficient'
                ? 'Calibrating' : adaptation.reliability.confidence;
            this.modelName.textContent = model.name ? model.name + ' · ' + model.id : model.id;
            this.modelStrategy.textContent = adaptation.decomposition + ' decomposition · ' +
                adaptation.toolStrategy + ' tools · ' + adaptation.verification + ' verification';
            this.modelDetails.textContent = adaptation.reliability.sampleCount +
                ' verified or human-reviewed task samples for this model and task type. ' +
                (adaptation.contextBudgetTokens
                    ? 'Context target: ' + adaptation.contextBudgetTokens.toLocaleString() + ' tokens. '
                    : 'Provider context limit not reported. ') +
                'Core permissions are unchanged.';
        } catch (error) {
            if (revision !== this.modelProfileRevision) return;
            this.runtimeBadge.textContent = 'Profile unavailable';
            this.modelState.textContent = 'Conservative mode';
            this.modelName.textContent = 'Selected model profile could not be loaded';
            this.modelStrategy.textContent = 'The chat agent falls back to one tool call at a time with independent verification.';
            this.modelDetails.textContent = error instanceof Error ? error.message : 'Open a project and configure a ready model.';
        }
    }

    async copyDraft() {
        const text = this.prompt.value.trim();
        if (!text) {
            this.status.textContent = 'Write a task brief before copying it.';
            return;
        }
        try {
            await navigator.clipboard.writeText(text);
            this.status.textContent = 'Task brief copied. It has not been sent or executed.';
        } catch {
            this.status.textContent = 'Clipboard access is unavailable in this window.';
        }
    }
}

inject(WorkspaceService)(BreezyAgentsWidget, undefined, 0);
inject(LanguageModelRegistry)(BreezyAgentsWidget, undefined, 1);
inject(BreezyRunnerClient)(BreezyAgentsWidget, undefined, 2);
inject(CommandRegistry)(BreezyAgentsWidget, undefined, 3);
inject(PreferenceService)(BreezyAgentsWidget, undefined, 4);
injectable()(BreezyAgentsWidget);
