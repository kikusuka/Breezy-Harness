import { inject, injectable } from '@theia/core/shared/inversify';
import { Widget } from '@theia/core/lib/browser';
import { CommandRegistry } from '@theia/core/lib/common';
import { WorkspaceService } from '@theia/workspace/lib/browser/workspace-service';

export class BreezyAgentsWidget extends Widget {
    static ID = 'breezy.agents';

    constructor(workspaceService, commandRegistry) {
        super();
        this.workspaceService = workspaceService;
        this.commandRegistry = commandRegistry;
        this.id = BreezyAgentsWidget.ID;
        this.title.label = 'Agents';
        this.title.caption = 'Agent workspace';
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
        intro.textContent = 'Direct work, inspect decisions, and stay in control.';
        titleGroup.append(eyebrow, heading, intro);
        this.runtimeBadge = document.createElement('span');
        this.runtimeBadge.className = 'breezy-agents-runtime';
        this.runtimeBadge.textContent = 'Runtime not connected';
        header.append(titleGroup, this.runtimeBadge);
        this.content.appendChild(header);

        this.layout = document.createElement('div');
        this.layout.className = 'breezy-agents-layout';
        this.content.appendChild(this.layout);

        this.roster = document.createElement('section');
        this.roster.className = 'breezy-agents-roster';
        this.layout.appendChild(this.roster);
        const rosterTitle = document.createElement('h2');
        rosterTitle.textContent = 'Agents';
        const rosterEmpty = document.createElement('div');
        rosterEmpty.className = 'breezy-agents-empty';
        const emptyMark = document.createElement('div');
        emptyMark.className = 'breezy-agents-empty-mark';
        emptyMark.textContent = '—';
        const emptyTitle = document.createElement('strong');
        emptyTitle.textContent = 'No agents connected';
        const emptyText = document.createElement('p');
        emptyText.textContent = 'Agents will appear here when an Agent Runtime is connected. This view never invents agent presence.';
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
        this.center.appendChild(conversationHeader);
        conversationHeader.appendChild(conversationTitle);

        const workspaceContext = document.createElement('div');
        workspaceContext.className = 'breezy-agents-context';
        this.contextValue = document.createElement('span');
        workspaceContext.append(this.contextValue);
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
        controlsTitle.textContent = 'Run controls';
        this.controls.appendChild(controlsTitle);
        for (const label of ['Start', 'Pause', 'Resume', 'Stop']) {
            const button = document.createElement('button');
            button.type = 'button';
            button.disabled = true;
            button.textContent = label;
            button.title = 'Unavailable until the Agent Runtime is connected.';
            this.controls.appendChild(button);
        }
        const controlNote = document.createElement('p');
        controlNote.textContent = 'Execution controls will become available when the runtime and permission gateway are connected.';
        this.controls.appendChild(controlNote);

        this.status = document.createElement('p');
        this.status.className = 'breezy-agents-status';
        this.status.setAttribute('role', 'status');
        this.content.appendChild(this.status);
        this.node.appendChild(this.content);

        this.workspaceListener = this.workspaceService.onWorkspaceChanged(() => this.updateContext());
        this.disposed.connect(() => this.workspaceListener.dispose());
        this.updateContext();
    }

    updateContext() {
        const roots = this.workspaceService.tryGetRoots();
        this.contextValue.textContent = roots.length
            ? 'Workspace: ' + roots.map(root => root.name || root.resource.toString()).join(', ')
            : 'No project folder open';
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
injectable()(BreezyAgentsWidget);
